/**
 * Compares pay invoice numbers with CAS: finds the CAS site each number was billed under, then asks CAS
 * for its amount due. Read-only. CAS coordinates stay inside this module and are never returned.
 */

/** outstanding: CAS amount_due > 0. unchecked: CFS is not configured. unknown: the lookup or CAS call failed. */
export type CasVerdict = 'outstanding' | 'settled' | 'notFound' | 'unknown' | 'unchecked'

export interface CasCheck {
  verdict: CasVerdict
  amountDue: number | null
}

// The CAS site each number was billed under (invoices.cfs_account_id), not the account's current row
const SITES_SQL = `
  SELECT DISTINCT ON (ir.invoice_number) ir.invoice_number, ca.cfs_party, ca.cfs_account, ca.cfs_site
    FROM pay.invoice_references ir
    JOIN pay.invoices i      ON i.id = ir.invoice_id
    JOIN pay.cfs_accounts ca ON ca.id = i.cfs_account_id
   WHERE ir.invoice_number = ANY($1::text[])
   ORDER BY ir.invoice_number, i.id`

async function sitesFor(numbers: string[]): Promise<Map<string, CfsSite>> {
  const sites = new Map<string, CfsSite>()
  if (!numbers.length) {
    return sites
  }
  for (const row of await warehouseQuery<Record<string, unknown>>(SITES_SQL, [numbers])) {
    if (row.cfs_party && row.cfs_account && row.cfs_site) {
      sites.set(String(row.invoice_number), {
        party: String(row.cfs_party), account: String(row.cfs_account), site: String(row.cfs_site)
      })
    }
  }
  return sites
}

/** One result per invoice number. A failure is `unknown`, never `settled`. */
export async function checkCasInvoices(invoiceNumbers: string[]): Promise<Map<string, CasCheck>> {
  const numbers = [...new Set(invoiceNumbers)]
  const result = new Map<string, CasCheck>()
  if (!cfsConfigured()) {
    numbers.forEach(n => result.set(n, { verdict: 'unchecked', amountDue: null }))
    return result
  }

  const sites = await sitesFor(numbers)
  let failures = 0
  await cfsMap(numbers, async (number) => {
    const site = sites.get(number)
    if (!site) {
      result.set(number, { verdict: 'unknown', amountDue: null })
      return
    }
    try {
      const invoice = await getCfsInvoice(site, number)
      result.set(number, invoice
        ? { verdict: invoice.amountDue > 0 ? 'outstanding' : 'settled', amountDue: invoice.amountDue }
        : { verdict: 'notFound', amountDue: null })
    } catch (error) {
      failures++
      result.set(number, { verdict: 'unknown', amountDue: null })
      if (failures <= 3) {
        // The error carries the HTTP status only, no URL
        log('WARNING', 'CAS invoice check failed', { status: (error as CfsError).status })
      }
    }
  })
  if (failures) {
    log('WARNING', 'CAS invoice checks failed', { failures, checked: numbers.length })
  }
  return result
}
