# Site Visit Planning & Monitoring Centre Implementation Report

## Objective
Enhance the existing SAM Site Schedule into a complete, database-backed Site Visit Planning & Monitoring Centre. The new workspace provides reconciled KPIs, a UTC day/week/month calendar, server-side filters, a sortable/paginated visit table, visit details, create/edit/cancel workflows, conflict warnings, and filtered CSV export without duplicating the scheduling system or inventing records.

## Root Cause Analysis
- The previous schedule was an inline React page with local state and `localStorage` persistence. KPIs, calendar events, filters, and table rows were not guaranteed to come from the database.
- `Total Assignments` counted `site_assignments`, while status cards counted `site_visits`. These are separate entities, so their totals are not required to match; inspections are also not visits.
- Live read-only database inspection confirmed the mismatch was real data, not a rendering bug:
  - `site_assignments`: `total=5`, `active="5"`, `inactive="0"`.
  - `site_visits`: `scheduled=1`, `in_progress=2`, `completed=3`, `cancelled=2`.
  - `upcoming=0`, `visitsWithoutAssignment=4`, `duplicateAssignments=[]`.
- Site-filter bleed was caused by a persisted `sam.schedule.siteFilter` browser value that survived navigation and differed between users/sessions. `listSites()` also relied on the API default `pageSize=20`, so large site lists were incomplete.
- Visit updates did not accept `siteId`, so changing a visit's site could not be persisted through the existing update API.
- Visit and assignment mutation routes did not enforce CSRF consistently, despite the app using HttpOnly cookie sessions elsewhere.

## Files Modified
### Database
- No new migration was required.
- The implementation reuses canonical `site_visits`, `site_assignments`, `clients`, `sites`, `employees`, `checkin_events`, `inspections`, `leave_requests`, and `employee_availability` tables.
- No duplicate schedule tables or synthetic records were added.

### API
- `apps/api/src/modules/scheduling/site-schedule.service.ts`
  - New server-backed workspace service.
  - Produces KPIs, definitions, reconciliation metadata, filtered/sorted/paginated visits, assignments, site lookups, capabilities, calendar metadata, CSV, and visit details.
  - Enforces object-level scoping for users with only `site_visits.read_self` / `site_assignments.read_self`.
  - `upcomingVisits` counts `scheduled` and `in_progress` visits with `planned_start >= now` in UTC.
  - `statusBreakdown` includes `no_show`; status counts sum to total visits and never include inspections.
  - CSV uses formula-prefix protection and respects active filters.
- `apps/api/src/modules/scheduling/site-schedule.routes.ts`
  - New RBAC-protected `/api/schedule-workspace` routes.
  - Validates status, IDs, and query parameters.
- `apps/api/src/app.ts`
  - Mounted `/api/schedule-workspace`.
- `apps/api/src/modules/scheduling/visits.service.ts`
  - `visitUpdateSchema` now accepts `siteId`.
  - Updates validate the final interval, active site, active assignment relationship, site/client relation, employee eligibility, assignment effective dates, and approved-leave/visit conflicts.
  - Assignment is re-resolved when site or employee changes.
  - The `to` date filter now includes the whole UTC day.
- `apps/api/src/modules/scheduling/visits.routes.ts`
  - Added `doubleCsrfProtection` to visit mutation routes.
  - Mapped `INVALID_SITE`, `INVALID_ASSIGNMENT`, `NO_ACTIVE_ASSIGNMENT`, and `INVALID_TRANSITION` errors.
- `apps/api/src/modules/scheduling/assignments.routes.ts`
  - Added `doubleCsrfProtection` to assignment mutation routes.
- `apps/api/tests/scheduling.integration.test.ts`
  - Added CSRF-aware mutation helper.
  - Added schedule workspace KPI, reconciliation, site-filter clearing, CSV, details, auditor scoping, and site-update preservation coverage.
- `apps/api/tests/checkin.integration.test.ts` and `apps/api/tests/inspections.integration.test.ts`
  - Updated setup mutations to use CSRF tokens after the route hardening.

### Web
- `apps/web/src/services/schedule-workspace.ts`
  - New typed API wrappers and DTOs for workspace, details, and CSV export.
- `apps/web/src/services/scheduling.ts`
  - Non-GET requests now send `X-CSRF-Token`.
  - Added `cancelVisit()`.
  - Added `createdAt` and `updatedAt` to the `Visit` DTO used by visit details.
- `apps/web/src/components/SiteSchedule.tsx`
  - New standalone responsive schedule workspace component.
  - KPI cards, KPI definitions, reconciliation note, filters, active-filter chips, UTC day/week/month calendar, sortable paginated table, instructions tooltip, details modal, create/edit/cancel modals, conflict warnings, and CSV export.
  - Uses `getSchedulingConflicts()` for advisory warnings while backend validation remains authoritative.
  - Avoids browser storage for filters and renders a permission-denied state without issuing schedule API calls.
- `apps/web/src/App.tsx`
  - Replaced the inline schedule block with `SiteSchedule`.
  - Wired site profile and Sites module `View Schedule` actions through `initialSiteId`.
  - Wired Dashboard and client visit navigation through `initialSearch`.
  - Replaced paginated site loading with `listSiteDirectory({ pageSize: 100 })`.
  - Restored `clientNameById` for check-in display after removing legacy schedule state.
- `apps/web/src/styles.css`
  - Added responsive `.ss-*` workspace styles and mobile breakpoints.
- `apps/web/tests/SiteSchedule.test.tsx`
  - New component coverage for KPIs, reconciliation, table columns, instructions, search/site filter navigation, calendar modes and details, create/edit preservation, conflict checks, CSV export, cancellation, and permissions.

## API Changes
| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/schedule-workspace/` | `site_visits.read`, `site_visits.read_self`, `site_assignments.read`, or `site_assignments.read_self` | Database-backed KPIs, definitions, reconciliation, visits, assignments, sites, and capabilities. |
| `GET /api/schedule-workspace/export` | Same schedule read permissions | Filtered CSV export of actual visit records. |
| `GET /api/schedule-workspace/visits/:id` | Same schedule read permissions, object-scoped | Visit details with attendance, linked inspection, and allowed transitions. |

Existing `/api/visits` and `/api/assignments` endpoints remain canonical for mutations and now enforce CSRF on write operations.

## Implemented Features
- **Live database data**: all KPIs, calendar events, table rows, filters, details, and exports come from backend/DB responses.
- **Honest KPIs**: assignment counts are separate from visit status cards; inspections are not counted as visits; definitions and reconciliation are displayed in the UI.
- **Calendar**: UTC day/week/month buckets, Previous/Next/Today, status-coloured events, and clickable details.
- **Filters**: client, site, auditor, status, date range, free-text search, active chips, individual clear, clear all, and accurate active-filter count.
- **Site filter fix**: no browser persistence; `View Schedule` sets an explicit site filter; clearing it shows all authorized visits.
- **Table**: Visit ID, Site, Client, Auditor, Start/End, Duration, Status, Instructions, and Actions; sortable columns, page size, pagination, and empty state.
- **Visit management**: create, edit, view, and permitted cancel actions with validation and refresh after success.
- **Edit preservation**: existing values are loaded into the form and unchanged values are submitted back rather than cleared.
- **Conflict checks**: backend enforces overlaps, approved leave, invalid intervals, invalid site/client relationships, and object-level authorization; frontend shows advisory details from the existing conflict endpoint.
- **Attendance/inspection preservation**: details show existing check-in/check-out and linked inspection data only; no automatic status changes were added.
- **Security**: HttpOnly session cookies, CSRF on mutations, RBAC, server-side scoping, and client/site restriction checks.
- **Responsive layout**: desktop grid, tablet wrapping, and mobile single-column layouts.

## Verification
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` equivalent per workspace:
  - API: `21` files, `147` tests passed.
  - Web: `13` files, `77` tests passed.
- `npm run build` — passed.
  - Existing non-blocking warning remains: `reports.ts` is dynamically imported by `App.tsx` and statically imported by `ReportsModule.tsx`.
  - Existing non-blocking Vite chunk-size warning remains unchanged.
- Live HTTP verification:
  - `GET http://127.0.0.1:4000/api/health` — `200`.
  - `GET http://localhost:5176/` — `200`.
  - Unauthenticated `GET /api/schedule-workspace` — `401`, confirming the protected route is mounted.
- Post-test read-only database verification repeated the counts above with no duplicate assignments or leaked integration records observed.

## Remaining Issues
- Browser console and pixel-level screenshots were not captured because no browser automation dependency is installed.
- `no_show` is included in the reconciliation status breakdown but is intentionally not one of the six requested KPI cards.
- `Total Assignments` can differ from visit status totals by design because assignments and visits are separate entities.
- The existing mixed static/dynamic `reports.ts` import warning and the large-bundle warning remain unchanged.
