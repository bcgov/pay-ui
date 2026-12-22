import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import type { H3Event } from 'h3'
import dashboardsHandler from '../../../server/api/v1/dashboards/index.get'
import nsfHandler from '../../../server/api/v1/dashboards/nsf.get'
import { reports } from '../../../server/reports'
import { getReportOrThrow } from '../../../server/utils/runReport'
import {
  canUseApp, canView, filterViewable, parseViewRoles, requireViewAccess, viewIdFromPagePath
} from '../../../server/utils/viewAccess'

// Nitro auto-imports these for server files; the test environment does not
const { config } = vi.hoisted(() => {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  return { config: { allowedRoles: '', viewRoles: '' } }
})
vi.stubGlobal('filterViewable', filterViewable)
vi.stubGlobal('requireViewAccess', requireViewAccess)
vi.stubGlobal('getRouterParam', (event: H3Event, name: string) => event.context.params?.[name])
vi.stubGlobal('findAnyReport', async (id: string) => reports.find(report => report.id === id))

mockNuxtImport('useRuntimeConfig', () => () => config)

function eventFor(roles: string[], params = {}) {
  return { context: { user: { sub: '1', roles }, params } } as unknown as H3Event
}

describe('view access', () => {
  beforeEach(() => {
    config.allowedRoles = 'staff'
    config.viewRoles = 'nsf=finance,ops; service-fees=finance'
  })

  it('parses roles per id', () => {
    expect(Object.fromEntries(parseViewRoles(' nsf = finance, ops ; service-fees=ops;')))
      .toEqual({ 'nsf': ['finance', 'ops'], 'service-fees': ['ops'] })
    expect(parseViewRoles('').size).toBe(0)
  })

  it('rejects malformed and duplicate entries', () => {
    for (const value of ['nsf', '=staff', 'nsf=a=b', 'nsf=a;nsf=b']) {
      expect(() => parseViewRoles(value)).toThrow('NUXT_VIEW_ROLES')
    }
  })

  it('lets allowed roles view everything and view roles only their own', () => {
    const rules = { all: ['staff'], byId: parseViewRoles('nsf=finance') }
    expect(canView(['staff'], 'nsf', rules)).toBe(true)
    expect(canView(['staff'], 'other', rules)).toBe(true)
    expect(canView(['finance'], 'nsf', rules)).toBe(true)
    expect(canView(['finance'], 'other', rules)).toBe(false)
    expect(canView(['public_user'], 'nsf', rules)).toBe(false)
  })

  it('lets a role in either config use the app', () => {
    expect(canUseApp(['staff'])).toBe(true)
    expect(canUseApp(['ops'])).toBe(true)
    expect(canUseApp(['public_user'])).toBe(false)
    config.allowedRoles = ''
    expect(canUseApp(['ops'])).toBe(true)
    expect(canUseApp(['staff'])).toBe(false)
    config.viewRoles = ''
    expect(canUseApp(['ops'])).toBe(false)
  })

  it('filters lists and throws 403 for a view the user cannot open', () => {
    const items = [{ id: 'nsf' }, { id: 'other' }]
    expect(filterViewable(eventFor(['staff']), items)).toEqual(items)
    expect(filterViewable(eventFor(['ops']), items)).toEqual([{ id: 'nsf' }])
    expect(() => requireViewAccess(eventFor(['ops']), 'nsf')).not.toThrow()
    expect(() => requireViewAccess(eventFor(['ops']), 'other')).toThrow(expect.objectContaining({ statusCode: 403 }))
  })

  it('guards the dashboard list, dashboard data and report lookup', async () => {
    expect(await dashboardsHandler(eventFor(['public_user']))).toEqual([])
    expect(await dashboardsHandler(eventFor(['ops']))).toHaveLength(1)
    const forbidden = { statusCode: 403 }
    await expect(nsfHandler(eventFor(['public_user']))).rejects.toMatchObject(forbidden)
    // Used by both the report API and the CSV export
    const id = 'service-fees'
    await expect(getReportOrThrow(eventFor(['ops'], { id }))).rejects.toMatchObject(forbidden)
    await expect(getReportOrThrow(eventFor(['finance'], { id }))).resolves.toMatchObject({ id })
  })

  it('finds the view id in page paths', () => {
    expect(viewIdFromPagePath('/en-CA/reports/service-fees')).toBe('service-fees')
    expect(viewIdFromPagePath('/dashboards/nsf/')).toBe('nsf')
    expect(viewIdFromPagePath('/en-CA')).toBeUndefined()
    expect(viewIdFromPagePath('/api/v1/reports/service-fees')).toBeUndefined()
  })
})
