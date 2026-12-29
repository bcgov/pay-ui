import type { H3Event } from 'h3'
import { hasAllowedRole, parseAllowedRoles } from './auth'

export interface AccessRules {
  /** Roles that can view every report and dashboard (`allowedRoles` config) */
  all: string[]
  /** Extra roles per report / dashboard id (`viewRoles` config) */
  byId: Map<string, string[]>
}

/** Parses the `viewRoles` config: `<id>=<role>,<role>;<id>=<role>`. Throws on a malformed entry. */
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

function accessRules(): AccessRules {
  const { allowedRoles, viewRoles } = useRuntimeConfig()
  return { all: parseAllowedRoles(allowedRoles), byId: parseViewRoles(viewRoles) }
}

/** A report without its own entry is only for the roles that can view everything. */
export function canView(userRoles: string[], id: string, rules: AccessRules): boolean {
  return hasAllowedRole(userRoles, [...rules.all, ...(rules.byId.get(id) ?? [])])
}

/** Whether these roles can use the app: they can view everything, or at least one report. */
export function canUseApp(userRoles: string[], rules = accessRules()): boolean {
  return hasAllowedRole(userRoles, [...rules.all, ...[...rules.byId.values()].flat()])
}

/** Keeps the reports or dashboards the signed-in user can view. */
export function filterViewable<T extends { id: string }>(event: H3Event, items: readonly T[]): T[] {
  const rules = accessRules()
  const userRoles = event.context.user?.roles ?? []
  return items.filter(item => canView(userRoles, item.id, rules))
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
