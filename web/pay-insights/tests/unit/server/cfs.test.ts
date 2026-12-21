import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { cfsConfigured, cfsMap, getCfsInvoice } from '../../../server/utils/cfs'

mockNuxtImport('useRuntimeConfig', () => () => ({
  cfs: {
    baseUrl: 'https://cfs.example/',
    clientId: 'id',
    clientSecret: 'secret',
    payConnector: 'pc',
    timeoutMs: '1000',
    concurrency: '2'
  }
}))

const site = { party: 'P1', account: 'A1', site: 'S1' }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('cfs client', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  it('is configured only with a base url and credentials', () => {
    expect(cfsConfigured()).toBe(true)
  })

  it('gets one invoice with a bearer token, using GET only', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ access_token: 'tok', expires_in: 3600 }))
      .mockResolvedValueOnce(json({ amount_due: 80.85, total: 80.85, status: 'OP' }))

    await expect(getCfsInvoice(site, 'REG1')).resolves.toEqual({ amountDue: 80.85, total: 80.85, status: 'OP' })
    const [url, init] = fetchMock.mock.calls[1]!
    expect(url).toBe('https://cfs.example/cfs/parties/P1/accs/A1/sites/S1/invs/REG1/')
    expect(init.method).toBe('GET')
    expect(init.headers.Authorization).toBe('Bearer tok')
  })

  it('returns null when CAS has no such invoice', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }))
    await expect(getCfsInvoice(site, 'REG2')).resolves.toBeNull()
  })

  it('does not put the url in errors', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }))
    await expect(getCfsInvoice(site, 'REG3')).rejects.toSatisfy((error: Error) => !error.message.includes('P1'))
  })

  it('runs tasks with limited concurrency and keeps the order', async () => {
    let running = 0
    let peak = 0
    const result = await cfsMap([1, 2, 3, 4, 5], async (n) => {
      running++
      peak = Math.max(peak, running)
      await new Promise(resolve => setTimeout(resolve, 5))
      running--
      return n * 10
    })
    expect(result).toEqual([10, 20, 30, 40, 50])
    expect(peak).toBe(2)
  })
})
