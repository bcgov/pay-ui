/**
 * NSF dashboard (bcgov/entity#35944): accounts whose PAD / NSF state is wrong, one row per account.
 * The read-only checks of the 35377 datafix notebook, without the fixes.
 *
 * Every finding is an invoice number on an account. Pay's own data finds the candidates, then CAS
 * (amount_due) decides whether anything is really owing. CAS coordinates never leave the server.
 */
import { PAD_STOP_SQL, REDEBIT_SQL, SUSPENDED_ZERO_SQL, SWALLOWED_SQL } from './queries'

export type NsfCategory = 'swallowedReturn' | 'redebitCycle' | 'padStop' | 'suspendedZero'

export interface NsfFinding {
  category: NsfCategory
  invoiceNumber: string | null
  payAmount: number | null
  casAmountDue: number | null
  casVerdict: CasVerdict | null
  returns: number | null
  lastActivity: string | null
  detail: string | null
}

export interface NsfAccount {
  authAccountId: string
  accountName: string | null
  categories: NsfCategory[]
  casAmountDue: number
  /** Most returns on any one invoice number, as recorded in pay (pay-queue skips some repeats) */
  maxReturns: number
  lastActivity: string | null
  findings: NsfFinding[]
}

export interface NsfDashboard {
  generatedAt: string
  cfsChecked: boolean
  lookbackDays: number
  summary: Record<NsfCategory, { accounts: number, numbers: number, amount: number }>
  accounts: NsfAccount[]
}

export const NSF_LOOKBACK_DAYS = [30, 90, 365, 0] as const
const CACHE_MS = 15 * 60 * 1000

type Row = Record<string, unknown>

const text = (value: unknown): string | null => (value === null || value === undefined ? null : String(value))
const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value))

/**
 * A number returned this many times is a re-debit loop: CAS keeps re-debiting it and the bank keeps
 * rejecting it. Between attempts CAS reports it "Fully PAID" and amount_due drops to 0, so neither
 * pay's PAID status nor CAS's $0 means money arrived. Seen on 7263 REG12359500 (Nov-Dec 2026): a
 * "900 Edit Reject" followed by "Fully PAID" the next day, at least 8 times.
 */
const LOOP_MIN_RETURNS = 2

const isLoop = (row: Row) => Number(row.returns) >= LOOP_MIN_RETURNS

const LOOP_DETAIL = (row: Row) =>
  `Re-debit loop: returned ${row.returns} times; CAS "Fully PAID" / $0 is not proof of payment`

// Returned once, nothing reported paid since, yet CAS shows $0: pay and CAS disagree
const CAS_MISMATCH = 'CAS shows $0 but the last payment in pay was returned - check CAS and the bank'

async function build(lookbackDays: number): Promise<NsfDashboard> {
  const [swallowed, redebit, padStop, suspendedZero] = await Promise.all([
    warehouseQuery<Row>(SWALLOWED_SQL),
    warehouseQuery<Row>(REDEBIT_SQL, [lookbackDays]),
    warehouseQuery<Row>(PAD_STOP_SQL, [lookbackDays]),
    warehouseQuery<Row>(SUSPENDED_ZERO_SQL)
  ])

  const numbers = [...new Set([...swallowed, ...redebit, ...padStop].map(row => String(row.invoice_number)))]
  const cas = await checkCasInvoices(numbers)

  const findings: Array<NsfFinding & { authAccountId: string, accountName: string | null }> = []
  /**
   * `trustSettled`: drop the number when CAS shows it settled. Never for a re-debit loop, where
   * CAS's $0 is only a debit in flight.
   */
  const add = (row: Row, category: NsfCategory, detail: string | null, trustSettled = true) => {
    const number = text(row.invoice_number)
    const check = number ? cas.get(number) : undefined
    if (check?.verdict === 'settled' && trustSettled) {
      return
    }
    findings.push({
      authAccountId: String(row.auth_account_id),
      accountName: text(row.account_name),
      category,
      invoiceNumber: number,
      payAmount: num(row.amount),
      casAmountDue: check?.amountDue ?? null,
      casVerdict: check?.verdict ?? null,
      returns: num(row.returns),
      lastActivity: text(row.last_activity),
      detail
    })
  }

  // Returned more than once: a re-debit loop, whatever pay's last status says and whatever CAS shows now
  const loopRows = new Map<string, Row>()
  for (const row of [...swallowed, ...redebit]) {
    if (isLoop(row) && !loopRows.has(String(row.invoice_number))) {
      loopRows.set(String(row.invoice_number), row)
    }
  }
  loopRows.forEach(row => add(row, 'redebitCycle', LOOP_DETAIL(row), false))

  // Returned once and never reported paid since. Kept when CAS shows $0, flagged as a mismatch.
  swallowed.filter(row => !isLoop(row)).forEach((row) => {
    const settled = cas.get(String(row.invoice_number))?.verdict === 'settled'
    add(row, 'swallowedReturn', settled ? CAS_MISMATCH : null, false)
  })

  // Returned once, then reported paid. Usually a real payment: only shown when CAS still has a balance.
  const swallowedNumbers = new Set(swallowed.map(row => String(row.invoice_number)))
  redebit.filter(row => !isLoop(row) && !swallowedNumbers.has(String(row.invoice_number)))
    .forEach(row => add(row, 'redebitCycle', `Reported paid ${row.paid_after_return} time(s) after a return`))
  padStop.forEach((row) => {
    const likelyDaily = Number(row.reported_paid) > 0 || Number(row.returns) > 1
    // A loop on a frozen account is exactly what needs a PAD Stop, even while CAS shows $0
    add(row, 'padStop', likelyDaily ? 'Likely still debited by CAS' : null, !isLoop(row))
  })
  suspendedZero.forEach((row) => {
    const reason = text(row.suspension_reason_code)
    add(row, 'suspendedZero', reason ? `Suspended: ${reason}` : 'No suspension reason or date recorded')
  })

  const byAccount = new Map<string, NsfAccount>()
  for (const { authAccountId, accountName, ...finding } of findings) {
    let account = byAccount.get(authAccountId)
    if (!account) {
      account = {
        authAccountId, accountName, categories: [], casAmountDue: 0, maxReturns: 0, lastActivity: null, findings: []
      }
      byAccount.set(authAccountId, account)
    }
    account.accountName ??= accountName
    account.findings.push(finding)
    if (!account.categories.includes(finding.category)) {
      account.categories.push(finding.category)
    }
    if (finding.lastActivity && (!account.lastActivity || finding.lastActivity > account.lastActivity)) {
      account.lastActivity = finding.lastActivity
    }
  }
  // CAS amount owing per account: each invoice number once, even if it is in two categories
  for (const account of byAccount.values()) {
    const due = new Map<string, number>()
    account.findings.forEach((f) => {
      if (f.invoiceNumber && f.casAmountDue) {
        due.set(f.invoiceNumber, f.casAmountDue)
      }
    })
    account.casAmountDue = [...due.values()].reduce((sum, value) => sum + value, 0)
    account.maxReturns = Math.max(0, ...account.findings.map(f => f.returns ?? 0))
    account.findings.sort((a, b) => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? ''))
  }

  const categories: NsfCategory[] = ['swallowedReturn', 'redebitCycle', 'padStop', 'suspendedZero']
  const summary = Object.fromEntries(categories.map((category) => {
    const matching = findings.filter(f => f.category === category)
    return [category, {
      accounts: new Set(matching.map(f => f.authAccountId)).size,
      numbers: matching.filter(f => f.invoiceNumber).length,
      amount: matching.reduce((sum, f) => sum + (f.payAmount ?? 0), 0)
    }]
  })) as NsfDashboard['summary']

  return {
    generatedAt: new Date().toISOString(),
    cfsChecked: cfsConfigured(),
    lookbackDays,
    summary,
    accounts: [...byAccount.values()].sort((a, b) =>
      b.maxReturns - a.maxReturns || b.categories.length - a.categories.length
      || (b.lastActivity ?? '').localeCompare(a.lastActivity ?? ''))
  }
}

/**
 * The dashboard for a lookback window. Cached for 15 minutes, because one build runs several
 * warehouse queries and one CAS call per invoice number. `refresh` rebuilds it.
 */
export function getNsfDashboard(lookbackDays: number, refresh = false): Promise<NsfDashboard> {
  return cachedBuild(`nsf-dashboard:${lookbackDays}`, CACHE_MS, () => build(lookbackDays), refresh)
}
