# Scheduling & Visit Management Enhancement Report

## 1. Existing implementation analysis
- **Frontend**: `apps/web/src/components/SiteSchedule.tsx` previously rendered a basic workspace using `schedule-workspace` data, filters, month/week/day calendar buckets, visit register, create/edit modals, conflict checks (`leave-workspace` conflicts), and CSV export. `apps/web/src/App.tsx` wires permissions, initial filters, create request, and refresh callbacks; route is Admin/authorized management via `site_visits.read*` / `site_assignments.read*` nav visibility.
- **Backend**: `GET /api/schedule-workspace`, `/export`, `/visits/:id` (`apps/api/src/modules/scheduling/site-schedule.routes.ts`) aggregate visits/assignments in `site-schedule.service.ts`. Mutations go through existing `/api/visits` and `/api/assignments` services with validation: active site, eligible auditor, active assignment, approved leave conflict, overlap lock, status transitions.
- **Data model**: `site_assignments` (active/inactive, effective dates), `site_visits` (planned/actual/status/purpose/notes), `checkin_events`, `inspections`, `inspection_evidence`, `reports`, `audit_events`.

## 2. New workspace design and components
- Upgraded `SiteSchedule.tsx` into adash-aligned operations workspace (`ss-*` + existing `adash-*` tokens/components).
- Header: UTC notice, filtered count, last updated timestamp, Refresh, Export CSV, Schedule Visit.
- KPI cards: 6 clickable cards with active state; click applies relevant filter and syncs calendar/register/count.
- Calculation panel: expandable “How these numbers are calculated” with backend definitions + reconciliation (status total, filtered visits, assignments with/without visits, visits without assignment).
- Filters: search/client/site/auditor/status/from/to, active filter chips, clear individual, Reset Filters, active count; all update KPIs/calendar/register together.
- Calendar: Day/Week/Month UTC calendar, prev/next/today, current period label, visit click opens detail, empty slot can prefill/create (authorized), +N more drills into date filter, selected visit highlighted.
- Register: 10 required columns, status badges, duration, view/edit/cancel, pagination 10/20/50/100, row selection/open detail, loading/empty states.
- Detail modal: visit info, site address, actual check-in/out, inspection/report status, evidence summary, activity timeline from audit/checkin/inspection events, allowed transitions, actions constrained by status/permissions.
- Create/Edit: reuse existing visit/assignment APIs; UTC datetime inputs labeled UTC; conflict prechecks; validation/error feedback; refresh workspace after success.

## 3. Features implemented
- Interactive KPI filtering and clear/reset behavior.
- Unified filter state with chips and active count.
- Calendar/register/KPI synchronization on filter/mutation/refresh.
- Visit detail workspace with execution/timeline/evidence/report data when available.
- CSV export respects current filters and UTC fields (existing backend export).
- Responsive `ss-*` CSS for desktop/tablet/mobile breakpoints.

## 4. APIs reused or modified
- **Reused**: `GET /api/schedule-workspace`, `GET /api/schedule-workspace/export`, `GET /api/schedule-workspace/visits/:id`, `POST/PUT /api/visits`, `POST /api/visits/:id/cancel`, `POST /api/assignments`, leave conflict endpoint via `getSchedulingConflicts`.
- **Modified**: `site-schedule.service.ts` detail payload enriched with `siteAddress`, inspection `submittedAt`, linked report summary, evidence summary, and timeline events (audit/checkin/inspection). No new endpoints added.
- **Frontend service**: `schedule-workspace.ts` types extended for enriched detail fields.

## 5. Database changes
- None. No migrations added.

## 6. Validation and conflict-handling logic
- Preserved backend rules: site active/client match, auditor eligibility/account status, active assignment required, approved leave conflict, overlap check with transaction lock, status transition validation, plannedEnd > plannedStart.
- Frontend prechecks conflicts via existing scheduling conflict API before create/edit save; blocks save on blocking conflicts and displays messages.
- Cancel/edit actions hidden/disabled based on status and `site_visits.manage`.

## 7. Role permission verification
- UI uses existing `hasPermission` checks; create/edit/cancel gated by `site_visits.manage`.
- Schedule route visibility remains tied to existing schedule/assignment read permissions in `App.tsx`.
- Backend RBAC preserved: workspace routes require auth and read permissions; visit mutations require `site_visits.manage`; self-scope enforced by workspace context.
- No API RBAC weakening.

## 8. Responsive testing results
- CSS includes responsive rules for 1400/1100/900/700/520 and fluid grids/table scroll/modal sizing.
- **Not browser-verified in this CLI session**: actual rendered screenshots/computed styles at 360/375/390/430/768/1024/1440 were not captured because no browser automation/screenshot tool was available.

## 9. API/web/typecheck/build results
- `npx tsc --noEmit -p apps/web/tsconfig.json` — pass.
- `npx tsc --noEmit -p apps/api/tsconfig.json` — pass.
- `npm run lint -w apps/web` — pass.
- `npm run build -w apps/web` — pass (existing Vite chunk-size/dynamic-import warnings).
- Full `npm run typecheck`, API/web tests not executed in this pass.

## 10. Known limitations / pending improvements
- **Drag-and-drop rescheduling not implemented**: avoided due risk of bypassing/duplicating backend validation and incomplete conflict UX; safe edit modal with conflict checks used instead.
- **Alerts panel** not added as separate widget; reconciliation/detail surfaces key issues, but dedicated operational alerts could be added from existing data.
- **Actual browser QA pending**: needs visual verification for before/after and all required breakpoints.
- Calendar month cells show compact cards and +N more; week/day are bucketed grids, not time-positioned absolute timeline blocks.
