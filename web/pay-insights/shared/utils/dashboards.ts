/**
 * Dashboards with their own page (not the generic `reports/[id]` page). The home page lists these,
 * so a new dashboard only needs its page and an entry here.
 * Title and description come from `page.home.dashboardList.<id>.title|description` in the locale files.
 */
export const DASHBOARDS = [
  { id: 'nsf', path: '/dashboards/nsf' }
] as const
