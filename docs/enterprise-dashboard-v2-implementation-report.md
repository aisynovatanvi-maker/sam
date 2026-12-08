# SAM — Enterprise Dashboard V2 Implementation and Verification Report

Date: 2026-11-26  
Scope: admin dashboard modernisation only; all other SAM workflows preserved.

## 1. Outcome

The existing admin dashboard was replaced with an enterprise Audit Operations Control Centre backed by one aggregated API endpoint. The implementation is complete, typechecks, lints, builds, passes the full automated suite, and returns live data from the running local environment.

No new runtime dependency was added. Charts are CSS/SVG based, existing `lucide-react` icons are reused, and existing session, RBAC, CSRF, and error handling conventions are preserved.

## 2. Implementation summary

### Backend

- Added `GET /api/dashboard/overview` in `apps/api/src/modules/dashboard/dashboard.routes.ts`.
- Rewrote `apps/api/src/modules/dashboard/dashboard.service.ts` to return:
  - `kpis` — six agreed KPIs.
  - `operational` — six agreed operational metrics.
  - `analytics` — period, month series, work mix, recovery outcomes.
  - `activity` — filterable/paginated cross-module timeline.
  - `recovery` — counts, pending requests, recent decisions.
  - `workspace` — permission-filtered registered modules.
  - `definitions` — label/description pairs surfaced by the UI.
  - `systemHealth` — real `SELECT 1` check, not fabricated status.
  - `generatedAt` — server timestamp in UTC.
- Query parameters:
  - `from`, `to`: `YYYY-MM-DD`; max range 24 months; invalid values return `400 VALIDATION_ERROR`.
  - `activityType`: `client`, `site`, `employee`, `visit`, `inspection`, `report`, `recovery`, plus aliases.
  - `activityLimit`: default 12, max 50.
  - `activityOffset`: default 0.
- RBAC:
  - `requireAuth` is always enforced.
  - The endpoint accepts any of the existing dashboard permissions.
  - Permission-scoped data is returned rather than hard-gating on `sam_administrator`, because HR/management users also land on the dashboard.
  - Unauthorised KPIs/operational values are zeroed and their labels are replaced with `Restricted` instead of leaking counts.
- Recovery workflow fixes in `apps/api/src/modules/account/account.service.ts`:
  - `listRecoveryRequests()` now returns `outcome`, `actionable`, and `processedAt`.
  - Generating a reset link atomically marks the request `approved` and sets `outcome = 'reset_link_generated'`.
  - Revoke and generate both check `affectedRows`; stale actions now throw `INVALID_REQUEST`.
  - `apps/api/src/modules/account/account.routes.ts` maps that stale case to `400 VALIDATION_ERROR` with `This request is no longer awaiting action.`

### Frontend

- Rewrote `apps/web/src/components/Dashboard.tsx` as the command centre:
  - Header with period filter, refresh, last-updated timestamp, and real database health.
  - Exactly six KPI cards and six operational metric cards.
  - Six visual analytics panels using CSS/SVG charts.
  - Cross-module activity timeline with filter chips and load-more.
  - Management workspace cards with permission-aware navigation.
  - Seven quick actions that reuse existing app workflows instead of duplicating them.
  - One consolidated recovery panel with pending requests, reset-link/revoke actions, and recent decisions.
  - Loading skeletons, explicit error banner, retry, and notice banner.
- Rewrote `apps/web/src/services/dashboard.ts` with the full response contract and query-string builder.
- Updated `apps/web/src/App.tsx`:
  - Added dashboard period/activity state, recovery busy state, and report search handoff.
  - Removed the legacy recovery request fetch and duplicate recovery section.
  - Added `handleDashboardNavigate`, `handleQuickAction`, `handleRecoveryAction`, and `loadMoreDashboardActivity`.
- Added `initialSearch` to `apps/web/src/components/ReportsModule.tsx` for inspection/report activity handoff.
- Repaired malformed dashboard CSS and orphaned `.sam-employees-header` block in `apps/web/src/styles.css`; added complete dashboard/component/responsive styles.

## 3. Metric definitions verified

| Metric | Definition |
| --- | --- |
| Total Clients | All registered client organisations. |
| Total Sites | All registered sites, including inactive sites. |
| Active Employees | `employment_status = 'active'`. |
| Site Visits | All recorded visits, including completed and cancelled. |
| Inspection Reports | All report records. |
| Pending Recovery Requests | Pending, unconsumed, unexpired requests with no outcome. |
| Upcoming Visits | `planned_start >= NOW()` with status `scheduled` or `in_progress`. |
| Ongoing Inspections | Draft inspections linked to an in-progress visit or check-in. |
| Completed Inspections | Submitted/amended inspections with a non-null `submitted_at`. |
| Pending Reports | Draft/submitted/changes-requested reports plus submitted inspections with no report. |
| Open Findings | Findings with status `open`, `in_progress`, or `resolved_pending_verification`. |
| Overdue Corrective Actions | Open/in-progress actions with `target_date < CURDATE()`. |

The definitions are returned by the API in `definitions` and shown in the UI via card `title` attributes.

## 4. Live data verification

Verified against the running services at `http://127.0.0.1:4000`:

- `POST /api/auth/login` → `200`.
- `GET /api/dashboard/overview?activityType=inspection&activityLimit=3` → `200`.
- `GET /api/dashboard/overview?from=nope&to=2026-11-26` → `400 VALIDATION_ERROR`.
- `GET /api/auth/csrf-token` → `200`.
- `GET /api/health` → `200`.
- `http://localhost:5176/` → `200`.

Representative live overview payload values:

```json
{
  "kpis": {
    "totalClients": 3,
    "totalSites": 5,
    "totalEmployees": 2,
    "totalSiteVisits": 8,
    "totalInspectionReports": 7,
    "pendingRecoveryRequests": 0
  },
  "operational": {
    "upcomingVisits": 0,
    "ongoingInspections": 1,
    "completedInspections": 4,
    "pendingReports": 10,
    "openFindings": 3,
    "overdueCorrectiveActions": 0
  },
  "activity": { "type": "inspection", "count": 3, "total": 5 },
  "recoveryCounts": { "pending": 0, "approved": 0, "rejected": 2, "total": 2 },
  "systemHealth": { "database": "ok", "checkedAt": "2026-11-26T04:57:04.475Z" },
  "period": { "from": "2025-12-01", "to": "2026-11-26" }
}
```

Earlier pre-fix probes showed the duplicated/invalid metrics; after the fixes `pendingRecoveryRequests`, `recovery.pendingRequests`, and stale revoke attempts behave correctly.

## 5. Automated tests

### Dashboard-specific

- `apps/api/tests/dashboard.integration.test.ts` — 6 tests, all passing:
  - auth `401`
  - consolidated shape with six KPIs and six operations
  - permission-scoped masking
  - activity filtering/pagination
  - validation errors
  - recovery generate/revoke workflow
- `apps/web/tests/Dashboard.test.tsx` — 4 tests, all passing:
  - renders KPIs, operations, analytics, recovery, quick actions
  - wires filters, navigation, load-more, and recovery callbacks
  - shows error banner and loading skeletons
  - shows restricted empty states without leaking data

### Full suite

- `npm run test`:
  - API: `18` files, `119` tests passed in `30.70s`.
  - Web: `7` files, `34` tests passed in `11.32s`.
- `npm run typecheck`: passed with 0 errors.
- `npm run lint`: passed with 0 errors.
- `npm run build`: passed.

Production build output:

- `dist/index.html` — 0.54 kB.
- `dist/assets/index-QnR2LeQc.css` — 91.59 kB, gzip 14.44 kB.
- `dist/assets/index-BWTCn-_4.js` — 459.32 kB, gzip 111.32 kB.
- Build warning: `reports.ts` is both statically and dynamically imported; this is pre-existing and non-blocking.

## 6. Responsive verification

Static CSS breakpoint audit performed for the requested widths:

- `1920px`: six-column KPI/operational grid, three-column chart grid, two-column workspace/recovery grids.
- `1440px`: six-column KPI/operational grid retained; chart grid drops to two columns at `<=1500px`.
- `768px`: hero stacks at `<=900px`; recovery grid stacks at `<=1100px`; charts become one column at `<=900px`; KPI/operational grids remain three columns.
- `375px`: KPI/operational/workspace grids become one column at `<=480px`; period controls become full width; action buttons flex-fill; search collapses; donut legend stacks; activity filters scroll horizontally; recovery table uses an `overflow:auto` wrapper.

No real-device browser UAT or screenshot capture was performed because no browser automation dependency is installed in the project.

## 7. Logs and console

- `dev-run.err.log`: no `error`, `failed`, or TypeScript errors after the implementation and HMR updates.
- `dev-run.log`: normal Vite HMR updates and API requests; dashboard overview calls returned `200`, the deliberate invalid-date probe returned `400`, and CSRF endpoint returned `200`.
- Browser console was not captured; no browser automation tool is available locally. No console error was reported by the running Vite process.

## 8. Constraints compliance

- No workflow rebuild: quick actions and workspace navigation reuse existing modules.
- Exactly six KPIs and six operational metrics; no additional headline metrics.
- One recovery section only; legacy duplicate removed from `App.tsx`.
- No Check-in or Client Portal cards added to the admin dashboard.
- No fabricated data and no new dependencies.
- Existing RBAC/CSRF/session/error conventions preserved.
- No sensitive administrator information exposed by the dashboard response.

## 9. Changed files

- `apps/api/src/modules/dashboard/dashboard.service.ts`
- `apps/api/src/modules/dashboard/dashboard.routes.ts`
- `apps/api/src/modules/account/account.service.ts`
- `apps/api/src/modules/account/account.routes.ts`
- `apps/api/tests/dashboard.integration.test.ts`
- `apps/web/src/services/dashboard.ts`
- `apps/web/src/components/Dashboard.tsx`
- `apps/web/src/App.tsx`
- `apps/web/src/components/ReportsModule.tsx`
- `apps/web/src/styles.css`
- `apps/web/tests/Dashboard.test.tsx`

Temporary read-only probe scripts used during verification were removed. No commit was created.
