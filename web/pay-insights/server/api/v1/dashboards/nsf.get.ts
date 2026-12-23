import { NSF_LOOKBACK_DAYS, getNsfDashboard } from '../../../dashboards/nsf'

/**
 * NSF dashboard: accounts in a bad PAD / NSF state.
 * `?lookbackDays=30|90|365|0` (0 = all time), `?refresh=1` to rebuild.
 */
export default defineEventHandler(async (event) => {
  requireViewAccess(event, 'nsf')
  const query = getQuery(event)
  const requested = Number(query.lookbackDays ?? 90)
  if (!(NSF_LOOKBACK_DAYS as readonly number[]).includes(requested)) {
    throw createError({ statusCode: 400, statusMessage: `lookbackDays must be one of ${NSF_LOOKBACK_DAYS.join(', ')}` })
  }
  return getNsfDashboard(requested, query.refresh === '1')
})
