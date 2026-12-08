# Enterprise Leave Management V2 Implementation Report

## Objective
Upgrade the SAM Leave module into a database-driven Leave Management and Workforce Availability Centre with live KPIs, calendar views, employee leave directory, scoped submissions and approvals, availability conflict checks, notifications, CSV export, tests, and auditor scheduling integration. Existing leave records, canonical tables, status workflow, and `/api/leave` endpoints are preserved.

## Root Cause Analysis
- The previous Leave page was a local-only React table with hardcoded statuses and frontend-filtered rows. KPIs were not derived from the database.
- `Leave.tsx` used hardcoded leave types and statuses, local state, `window.alert()`, and no calendar, availability, approval queue, notification, or CSV workflow.
- Existing `leave_requests` and `employee_availability` were the correct canonical tables. A parallel leave system would have duplicated data and broken scheduling/audit history.
- Auditors had `leave.read_self` and `leave.create`, but Leave navigation was hidden by `auditorHiddenNavKeys`. HR had `leave.read`/`leave.decide` but lacked self-service leave permissions.
- Scheduling used `hasOverlappingLeave()`, which treats `pending` and `approved` requests as conflicts. That is correct for duplicate leave submission, but too strict for visit scheduling.
- Availability restoration needed to be explicit after approved-leave cancellation instead of relying on frontend state.
- Existing notification infrastructure and `createNotificationForConnection()` already supported dedupe keys and audit events, so the new workflow uses that path instead of adding another notification system.
- Unsupported enterprise concepts were identified: leave balances, half-day leave, working-day policy, and supporting documents. These are reported as `false` capabilities rather than fabricated.

## Files Modified
### Database
- `database/migrations/032_leave_workspace_enhancements.sql`
  - Applied successfully with `npm run db:migrate -w apps/api -- --confirm`.
  - Added `idx_leave_employee_status_dates` on `leave_requests`.
  - Added `idx_availability_employee_status_dates` on `employee_availability`.
  - Granted `leave.read_self` and `leave.create` to the `hr` role.
  - No duplicate leave tables were introduced.

### API
- `apps/api/src/modules/leave/leave.service.ts`
  - Added `hasApprovedLeave(employeeId, startDate, endDate, excludeId?)` for scheduling conflicts.
  - Kept `hasOverlappingLeave()` for duplicate leave submission validation across pending/approved requests.
  - Added transaction-safe validation with `SELECT id FROM employees WHERE id = ? FOR UPDATE`.
  - Added approver notification delivery to active users with `leave.decide`.
  - Added owner notifications for submit, approve, reject, withdrawal, and cancellation with stable dedupe keys.
  - Added `cancelLeaveRequest(id, actorUserId, note, canManageAll)` for pending/approved requests; uses `withdrawn` status and preserves original decision history.
  - Refactored create, decide, and withdraw paths to use transactions and row locking.
- `apps/api/src/modules/leave/leave-workspace.service.ts`
  - New server-backed workspace service for KPIs, directory, calendar, approvals, availability, scheduling conflicts, leave types, and CSV export.
  - Uses explicit DTOs, named fields, safe SQL aliases, and database-derived totals.
  - KPI definitions and capability metadata are returned with the overview.
  - Calendar groups by `day`, `week`, or `month`.
  - CSV export respects active filters and uses `csvCell()` formula-prefix protection.
- `apps/api/src/modules/leave/leave-workspace.routes.ts`
  - New RBAC-protected `/api/leave-workspace` routes.
  - Uses `requireAuth` and `doubleCsrfProtection` for mutations.
  - Forces non-`leave.read` users to their own employee record.
  - Preserves legacy `/api/leave` routes for compatibility.
- `apps/api/src/modules/scheduling/visits.service.ts`
  - Visit creation now checks approved leave only.
  - Visit updates re-check approved leave when employee or planned dates change and the visit is not cancelled/no-show.
- `apps/api/src/modules/scheduling/assignments.service.ts`
  - Assignment creation checks approved leave only when an explicit effective date window exists.
  - Assignments without explicit dates remain valid because they are not tied to an unavailable period.
- `apps/api/src/modules/scheduling/visits.routes.ts` and `assignments.routes.ts`
  - Map `LEAVE_CONFLICT` to HTTP `409`.
- `apps/api/src/app.ts`
  - Mounted `/api/leave-workspace`.

### Web
- `apps/web/src/services/leave-workspace.ts`
  - New typed API wrappers and DTOs for the Leave workspace.
  - Includes downloadable CSV helper.
  - Uses a widened `queryString` type so explicit interface-based query DTOs are accepted without index signatures.
- `apps/web/src/components/LeaveModule.tsx`
  - New standalone responsive Leave workspace.
  - Overview cards: Total Requests, Pending, Approved, Rejected, Withdrawn, On Leave Today, Upcoming Approved.
  - Leaves KPI definitions visible so values are not misrepresented.
  - Tabs: Overview/Directory, Calendar, Approvals, Submit, Availability.
  - Directory supports search, status, leave type, employee, date range, sorting, pagination, reset, and CSV export.
  - Calendar supports day/week/month grouping from server data.
  - Approvals support approve/reject with decision notes; submit, withdraw, and cancel are available by permission.
  - Availability combines manual `employee_availability` records with approved-leave blocks.
  - Uses `onNotification()` instead of `window.alert()`.
  - Exposes unsupported capabilities as disabled/unsupported information rather than fake controls.
- `apps/web/src/App.tsx`
  - Replaced the legacy inline Leave table with `LeaveModule`.
  - Enabled auditor Leave navigation by adding `"leave"` to `auditorLandingPages` and removing it from `auditorHiddenNavKeys`.
  - Added `leaveSearch` and wired it into the new module.
  - Added frontend scheduling conflict warnings for `newVisit` and `editVisitForm` using `GET /api/leave-workspace/conflict`.
  - Added `.sam-leave-conflict-warning` presentation for warning messages.
- `apps/web/src/styles.css`
  - Added responsive `.lm-*` workspace styles for wide desktop, tablet, and narrow mobile layouts.
  - Added scheduling conflict warning styles.

### Tests
- `apps/api/tests/leave-workspace.integration.test.ts`
  - Covers database KPIs, employee scoping, formula-safe CSV export, pending leave scheduling allowance, approved-leave visit block, visit-update conflict block, conflict endpoint reporting, cancellation/availability restoration, and owner notification delivery.
  - Preserves the existing `employees.integration.test.ts` duplicate-overlap coverage.
- `apps/web/tests/LeaveModule.test.tsx`
  - Covers KPI rendering, explicit employee fields, KPI definitions, directory CSV export, approval decision flow, notification callback, and calendar grouping.

## API Changes
| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/leave-workspace/overview` | `leave.read` or `leave.read_self` | Live KPIs, definitions, capabilities, and first page of scoped requests. |
| `GET /api/leave-workspace/directory` | `leave.read` or `leave.read_self` | Scoped, filtered, sorted, paginated leave directory. |
| `GET /api/leave-workspace/calendar` | `leave.read` or `leave.read_self` | Leave calendar grouped by day/week/month. |
| `GET /api/leave-workspace/approvals` | `leave.read` or `leave.read_self` | Pending approval queue. |
| `GET /api/leave-workspace/types` | `leave.read` or `leave.read_self` | Leave types derived from existing records. |
| `GET /api/leave-workspace/availability` | `leave.read` or `leave.read_self` | Manual availability plus approved-leave blocks. |
| `GET /api/leave-workspace/conflict` | `leave.read` or `leave.read_self` | Approved leave, pending leave, availability, and visit conflict details. |
| `GET /api/leave-workspace/export` | `leave.read` or `leave.read_self` | Filtered CSV export with safe columns and formula protection. |
| `POST /api/leave-workspace/requests` | `leave.create` | Submit a leave request with transaction-safe overlap validation. |
| `POST /api/leave-workspace/requests/:id/withdraw` | Owner or `leave.read` | Withdraw a request. |
| `POST /api/leave-workspace/requests/:id/decide` | `leave.decide` | Approve or reject a pending request. |
| `POST /api/leave-workspace/requests/:id/cancel` | `leave.decide` | Cancel a pending/approved request and restore scheduling availability. |

## Implemented Features
- **Canonical data only**: uses existing `leave_requests` and `employee_availability`; no duplicate leave tables or synthetic leave data.
- **Live KPIs**: totals and status counts computed from filtered database rows.
- **KPI definitions**: displayed in the UI so metrics are auditable and not misleading.
- **Directory**: employee code/name, department, job title, leave type, dates, inclusive duration, reason, status, decision note, decided/withdrawn/created timestamps.
- **Filtering and pagination**: server-side search, status, leave type, employee, date range, sorting, page, and page size.
- **Calendar**: day/week/month buckets built from existing leave records.
- **Approval workflow**: approvers see pending requests and can approve/reject with a note; requesters receive owner notifications.
- **Self-service scoping**: employees and auditors see only their own requests; managers with `leave.read` can view all.
- **HR access**: HR now has both administrative and self-service leave permissions.
- **Auditor access**: Leave navigation and workspace are visible and usable for auditors.
- **Scheduling integration**:
  - Pending or rejected leave no longer blocks visits or dated assignments.
  - Approved leave blocks visit creation and relevant visit rescheduling.
  - Dated assignments check approved leave only when effective dates are supplied.
  - Backend enforces conflicts; frontend warnings are advisory only.
- **Availability restoration**: cancelling approved leave changes status to `withdrawn`, retaining decision history while removing the approved-leave block.
- **Notifications**: deduped submit/approve/reject/withdraw/cancel notifications through existing notification infrastructure.
- **CSV export**: respects active filters, includes only safe directory fields, and protects against formula injection.
- **Capability honesty**: balances, half-day leave, working-day policy, and supporting documents are explicitly reported as unsupported.
- **Responsive layout**: desktop grid, tablet wrapping, and mobile single-column forms/tables.

## Verification
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — passed:
  - API: `21` files, `141` tests passed.
  - Web: `12` files, `70` tests passed.
- `npm run build` — passed.
  - Existing non-blocking warning remains: `reports.ts` is dynamically imported by `App.tsx` and statically imported by `ReportsModule.tsx`.
  - Existing non-blocking Vite chunk-size warning remains unchanged.
- Migration `032_leave_workspace_enhancements.sql` — applied successfully.
- Live HTTP verification:
  - `GET http://127.0.0.1:4000/api/health` — `200`.
  - `GET http://localhost:5176/` — `200`.
  - Unauthenticated `GET /api/leave-workspace/overview` — `401`, confirming the protected route is mounted.
- Responsive verification was performed through component tests and CSS breakpoint review.

## Remaining Issues
- Browser console and pixel-level screenshots were not captured because no browser automation dependency is installed.
- Leave balances, half-day leave, working-day policy, and supporting documents remain intentionally unsupported because the schema has no source data for them.
- Legacy `/api/leave` remains available for compatibility; the new workspace uses `/api/leave-workspace`.
- The existing mixed static/dynamic import warning for `reports.ts` and the large-bundle warning remain unchanged.
