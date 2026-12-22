# PAY Insights

Read-only ops reports. A single server-side rendered Nuxt app:

- `app/` — pages and layout (uses the `@sbc-connect/nuxt-base` header, footer and theme).
- `server/routes/auth/` — Keycloak login (authorization code + PKCE), callback and logout.
- `server/middleware/auth.ts` — every page and `/api` route needs a signed-in user with one of
  `NUXT_ALLOWED_ROLES`. Pages redirect to login; `/api` returns 401 / 403.
- `server/api/` — data routes. Pages call them with `useFetch`.
- `server/utils/warehouse.ts` — read-only session and a statement timeout. Use
  `warehouseQuery(sql, params)` with `$1, $2, ...` placeholders only.

This app runs as a Node server (`.output/server/index.mjs`), not as static files on Firebase.

## Local development

```bash
cp .env.example .env
pnpm install
pnpm dev
```

The app runs at http://localhost:3002. You need:

- A Keycloak client id (public client, PKCE) with `http://localhost:3002/auth/callback`
  as a valid redirect URI.
- `NUXT_SESSION_PASSWORD` — at least 32 random characters.
- `NUXT_ALLOWED_ROLES` — e.g. `staff`.
- For the warehouse, start `cloud-sql-proxy` and fill in the local `NUXT_WAREHOUSE_*` values.

In GCP, set `NUXT_WAREHOUSE_INSTANCE_CONNECTION_NAME` and `NUXT_WAREHOUSE_IAM_USER` instead — the
Cloud SQL connector uses IAM auth with the service's own identity, so no password or keyfile is needed.

## Who can view what

- `NUXT_ALLOWED_ROLES` — Keycloak realm roles that can use the app at all, comma-separated. Required: when it
  is empty, nobody can.
- `NUXT_VIEW_ROLES` — roles per report or dashboard, by id: `nsf=role1,role2;service-fees=role3;*=role4`.
  - The id is the last part of the page URL (`/reports/<id>`, `/dashboards/<id>`), including `view-...` reports.
  - `*` covers every id without its own entry. Without `*`, those are open to every app user.
  - `nsf=` (no roles) lets nobody in. A malformed value fails every request instead of opening a report.

A role listed in `NUXT_VIEW_ROLES` must also be in `NUXT_ALLOWED_ROLES`. The home page lists only what the
user can view; pages, API and CSV export return 403 for the rest. Config changes apply after a restart, and
a change to a user's Keycloak roles applies at their next login.

## Adding a report

1. Add a definition in `server/reports/<id>.ts` with `defineReport` — title, filters, SQL and columns.
   See `server/reports/service-fees.ts`.
2. Register it in `server/reports/index.ts`.

The home page, report page (`/reports/<id>`), filters, totals, table and CSV export
(`/api/v1/reports/<id>/export.csv`) come from the definition. In the SQL:

- Use named parameters: `:paymentMethod`. A `period` filter (fiscal year or custom date range)
  provides `:<key>Start` and `:<key>End` — UTC timestamps, end exclusive, matching how PAY stores dates.
  A `fiscalYear` filter provides `:fiscalYear`, `:fiscalYearStart` and `:fiscalYearEnd`.
- Cast parameters that can be NULL, e.g. `(:paymentMethod::text IS NULL OR ...)`.
- Aggregate in SQL and don't add `LIMIT`.

## Adding a dashboard

Use a dashboard when a report doesn't fit one SQL table, e.g. it combines several queries or checks CAS.
See the NSF dashboard (`app/pages/dashboards/nsf.vue`, `server/dashboards/nsf/`).

1. Add the page in `app/pages/dashboards/<id>.vue`, its logic in `server/dashboards/<id>/`
   and its data route in `server/api/v1/dashboards/<id>.get.ts`. The route must call
   `requireViewAccess(event, '<id>')` first.
2. Add `{ id, path }` to `shared/utils/dashboards.ts`. The home page lists it from there.
3. Add `page.home.dashboardList.<id>.title` and `description` to the locale files.

Shared page components (`app/components/`):

- `DashboardToolbar` — filters (default slot), "Checked {time}" and Refresh.
- `SummaryCards` — clickable summary cards, e.g. to filter by category.
- `ExpandableTable` — rows that open to a detail table; override a cell with `#cell-<key>` / `#detail-<key>`.
- `formatMoney` / `formatPacificTime` in `app/utils/format.ts`.

Shared server helpers:

- `server/utils/cache.ts` — `cachedBuild(key, ttlMs, build)` keeps a slow result in memory.
- `server/utils/cfs.ts` — read-only CFS (CAS) client: `getCfsInvoice`, `cfsGet`, `cfsMap`.
  Needs `NUXT_CFS_*`; without them `cfsConfigured()` is false and the CAS check is skipped.
- `server/utils/casCheck.ts` — `checkCasInvoices(numbers)` looks up CAS amount due for invoice numbers.
