import type { H3Event } from 'h3'
import { hasAllowedRole, parseAllowedRoles } from './auth'

/** Entry in `viewRoles` that applies to every report and dashboard without its own entry. */
const DEFAULT_ENTRY = '*'

/**
 * Parses the `viewRoles` config: `<id>=<role>,<role>;<id>=<role>`.
 * Throws on a malformed entry, so a typo can't quietly leave a report open.
 */
export function parseViewRoles(value: unknown): Map<string, string[]> {
  const result = new Map<string, string[]>()
  for (const entry of String(value ?? '').split(';').map(part => part.trim()).filter(Boolean)) {
    const [id = '', roles, ...rest] = entry.split('=').map(part => part.trim())
    if (!id || roles === undefined || rest.length || result.has(id)) {
      throw new Error(`Invalid or duplicate NUXT_VIEW_ROLES entry: "${entry}"`)
    }
    result.set(id, parseAllowedRoles(roles))
  }
  return result
}

/**
 * Whether a user with these roles can view a report or dashboard. Its own entry wins, then `*`.
 * With neither, every app user can view it. An entry with no roles (`nsf=`) lets nobody in.
 */
export function canView(userRoles: string[], id: string, viewRoles: Map<string, string[]>): boolean {
  const allowed = viewRoles.get(id) ?? viewRoles.get(DEFAULT_ENTRY)
  return allowed === undefined || hasAllowedRole(userRoles, allowed)
}

/** Keeps the reports or dashboards the signed-in user can view. */
export function filterViewable<T extends { id: string }>(event: H3Event, items: readonly T[]): T[] {
  const viewRoles = parseViewRoles(useRuntimeConfig().viewRoles)
  const userRoles = event.context.user?.roles ?? []
  return items.filter(item => canView(userRoles, item.id, viewRoles))
}

/** Throws 403 unless the signed-in user can view this report or dashboard. */
export function requireViewAccess(event: H3Event, id: string): void {
  if (!filterViewable(event, [{ id }]).length) {
    throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  }
}

/** The report or dashboard id in a page path, e.g. `/en-CA/reports/service-fees`. */
export function viewIdFromPagePath(path: string): string | undefined {
  return /^(?:\/[a-z]{2}-[a-z]{2})?\/(?:reports|dashboards)\/([^/]+)/i.exec(path)?.[1]
}
