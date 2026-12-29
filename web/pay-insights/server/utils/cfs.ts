/**
 * Read-only client for CFS (CAS), for any report that needs to compare pay with CAS.
 *
 * Only GET requests are sent; there is no way to write to CAS through this module.
 * CFS URLs carry the customer's party / account / site, so they are never logged or
 * returned in errors, and callers must not send them to the browser.
 */

export interface CfsSite {
  party: string
  account: string
  site: string
}

export interface CfsInvoice {
  amountDue: number
  total: number | null
  status: string | null
}

export class CfsError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

interface CachedToken {
  value: string
  expiresAt: number
}

let token: CachedToken | undefined
let tokenPromise: Promise<string> | undefined

function config() {
  const cfs = useRuntimeConfig().cfs
  return {
    baseUrl: String(cfs.baseUrl ?? '').replace(/\/+$/, ''),
    clientId: String(cfs.clientId ?? ''),
    clientSecret: String(cfs.clientSecret ?? ''),
    payConnector: String(cfs.payConnector ?? ''),
    timeoutMs: Number(cfs.timeoutMs) || 30000,
    concurrency: Math.max(1, Number(cfs.concurrency) || 5)
  }
}

/** True when CFS credentials are set. Reports should still work without CFS, marked as unchecked. */
export function cfsConfigured(): boolean {
  const { baseUrl, clientId, clientSecret } = config()
  return Boolean(baseUrl && clientId && clientSecret)
}

async function fetchToken(): Promise<string> {
  const { baseUrl, clientId, clientSecret, payConnector, timeoutMs } = config()
  if (!cfsConfigured()) {
    throw new CfsError('CFS is not configured')
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
  const response = await fetch(`${baseUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Pay-Connector': payConnector
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!response.ok) {
    throw new CfsError('CFS token request failed', response.status)
  }
  const body = await response.json() as { access_token?: string, expires_in?: number }
  if (!body.access_token) {
    throw new CfsError('CFS returned no access token')
  }
  // Renew a minute early so a token never expires mid-run
  const lifetimeSeconds = Number(body.expires_in) || 300
  token = { value: body.access_token, expiresAt: Date.now() + Math.max(lifetimeSeconds - 60, 30) * 1000 }
  return token.value
}

async function getToken(forceNew = false): Promise<string> {
  if (!forceNew && token && token.expiresAt > Date.now()) {
    return token.value
  }
  // One token request at a time, shared by every caller waiting for it
  tokenPromise ??= fetchToken().finally(() => {
    tokenPromise = undefined
  })
  return tokenPromise
}

/**
 * GET a CFS path (starting with `/cfs/`). Returns null on 404.
 * Retries once with a new token on 401.
 */
export async function cfsGet<T>(path: string): Promise<T | null> {
  if (!path.startsWith('/cfs/')) {
    throw new CfsError('CFS path must start with /cfs/')
  }
  const { baseUrl, payConnector, timeoutMs } = config()
  for (const retry of [false, true]) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${await getToken(retry)}`,
        'Content-Type': 'application/json',
        'Pay-Connector': payConnector
      },
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (response.status === 401 && !retry) {
      continue
    }
    if (response.status === 404) {
      return null
    }
    if (!response.ok) {
      throw new CfsError('CFS request failed', response.status)
    }
    return await response.json() as T
  }
  throw new CfsError('CFS request failed', 401)
}

/** One CAS invoice, or null if CAS has no invoice with that number on the site. */
export async function getCfsInvoice(site: CfsSite, invoiceNumber: string): Promise<CfsInvoice | null> {
  const segments = [site.party, site.account, site.site, invoiceNumber].map(encodeURIComponent)
  const path = `/cfs/parties/${segments[0]}/accs/${segments[1]}/sites/${segments[2]}/invs/${segments[3]}/`
  const body = await cfsGet<{ amount_due?: unknown, total?: unknown, status?: unknown }>(path)
  if (!body) {
    return null
  }
  if (body.amount_due === null || body.amount_due === undefined) {
    throw new CfsError('CFS response had no amount_due')
  }
  return {
    amountDue: Number(body.amount_due),
    total: body.total === null || body.total === undefined ? null : Number(body.total),
    status: typeof body.status === 'string' ? body.status : null
  }
}

/** Runs `task` for each item, at most `cfs.concurrency` at a time, keeping the input order. */
export async function cfsMap<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await task(items[index] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(config().concurrency, items.length) }, worker))
  return results
}
