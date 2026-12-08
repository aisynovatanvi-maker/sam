# Inspection Management & Audit Tracking Centre Implementation Report

## 1. Objective
Deliver a database-backed Inspection Management & Audit Tracking Centre in the SAM Site Inspections page with live KPIs, a filterable inspection register, a full inspection detail workspace, and the existing inspection/report lifecycle preserved. The implementation must not use static mockups, dummy records, duplicate inspection tables, or parallel APIs.

## 2. Database investigation and reconciliation
Read-only investigation was run through `C:\Users\USER\AppData\Local\Temp\opencode\inspection-audit-query.mjs` using only `SELECT`/`SHOW`; it did not modify workspace files or database records.

Verified schema and data facts:
- Canonical table is `inspections`; no replacement inspection table was created.
- `inspections.status` enum is `draft`, `submitted`, `amended`; there is no DB `in_progress` status.
- Current dataset: `5` inspections total, `1` draft, `4` submitted, `1` generated report in draft, `0` issued reports, `0` inspections linked to scheduled visits.
- Key user records:
  - `251`: site `44`, `20 November 2026`, draft.
  - `250`: site `45`, `21 November 2026`, submitted.
  - `249` and `248`: site `189`, `23 November 2026`, submitted.
  - `151`: site `189`, `12 December 2026`, submitted; displayed site label is `Kopar Khairane`.
- `249`/`248` have `site_visits.planned_start = 2026-12-12` but `inspections.inspection_date = 2026-11-23`; the inspection date is treated as authoritative for the register.
- MariaDB is `10.4.32-MariaDB`, DB `time_zone = SYSTEM`, system `Asia/Calcutta`; `apps\api\src\db\pool.ts:16` uses `timezone: "Z"`. Register dates are formatted with SQL `DATE_FORMAT`, while TIMESTAMP activity fields are converted with `CONVERT_TZ(..., '+00:00', '+05:30')`.
- `audit_events` uses `occurred_at`, not `created_at`; the detail activity query now selects `ae.occurred_at AS createdAt` and orders by `ae.occurred_at`.
- Existing tables reused: `inspections`, `inspection_items`, `findings`, `corrective_actions`, `evidence_files`, `site_visits`, `sites`, `clients`, `employees`, `reports`, `audit_events`, `users`, `roles`, `notification`.

## 3. Backend changes

### `apps\api\src\modules\inspections\inspections.service.ts`
Added the database-backed read model:
- `INSPECTION_WORKSPACE_FROM` and `INSPECTION_WORKSPACE_SORT`.
- `reportStatusLabel()` and `inspectionDisplayStatus()`.
- `mapInspectionWorkspaceRow()`.
- `inspectionWorkspaceWhere()`.
- `getInspectionWorkspace(filters, scope)`.
- `getInspectionWorkspaceDetail(id, scope)`.

KPI definitions are calculated server-side from the same scoped rows used by the register:
- `totalInspections`: `COUNT(inspections)`.
- `scheduledInspections`: inspections linked to `site_visits.status = 'scheduled'`.
- `inProgressInspections`: `draft` or `amended`.
- `completedInspections`: `submitted`.
- `reportsGenerated`: latest `reports` row exists.
- `reportsIssued`: latest `reports.status = 'issued'`.
- Findings and corrective-action KPIs are derived from linked real rows.
- Each inspection is counted once; scheduled visits are not counted as inspections; draft report is not issued; missing reports are not generated.

The detail workspace returns typed sections for inspection, checklist items, findings, evidence, corrective actions, reports, and activity history. Activity combines inspection-target events and related finding/evidence events by inspection ID metadata.

### `apps\api\src\modules\inspections\inspections.routes.ts`
Added:
- `GET /api/inspections/workspace` with search, client, site, auditor, status, report status, date range, sorting, and pagination.
- `GET /api/inspections/:id/workspace` with ownership validation before returning the full detail workspace.
- Hardened `POST /api/inspections/start`.

Authorization:
- `inspections.read` gives global workspace access and allows manager-selected auditors.
- `inspections.read_self` scopes rows to the signed-in user's linked employee record.
- HR-only and unrelated permission sets receive `403`.
- Auditor selection for self-service callers is session-derived; no administrator-as-auditor fallback exists.

Start validation:
- Valid client/site relationship, active site, valid date, active eligible auditor.
- Optional scheduled visit must match client, site, auditor, and inspection date.
- If no matching visit exists, `createVisit()` enforces active assignment, leave conflict, and overlapping-visit rules.
- Duplicate inspection by the same site/auditor/date is reused or requires explicit `forceNew`.
- Preserves the selected date when validation fails.

Exact user-facing errors added include:
- `Select a valid client.`
- `The selected site does not belong to the selected client.`
- `Your account is not linked to an employee profile.`
- `The selected visit does not match this client, site, auditor and inspection date.`
- `No active assignment links the selected auditor to this site. Choose an assigned visit or ask a coordinator to schedule one.`
- `Choose a valid date range.`
- `You do not have permission to view inspections.`

## 4. Frontend changes

### `apps\web\src\services\inspections.ts`
Added typed wrappers and types for:
- `getInspectionWorkspace()` and `getInspectionWorkspaceDetail()`.
- `amendInspection()`.
- Workspace KPI, row, filter, and result types.
- Detailed inspection, finding, action, report, and activity types.
- Expanded `startInspection()` input for client, site, auditor, visit, date, and force-new.

### `apps\web\src\App.tsx`
Replaced the placeholder Site Inspections UI with the database-backed workspace:
- Exact page title: `Site Inspections`.
- Exact subtitle: `Plan, initiate and manage site inspections while tracking audit progress, findings and inspection records.`
- Exact primary action: `+ Start New Inspection`.
- Required sections: `Inspection KPI Dashboard`, `Start New Inspection`, `Inspection Register`, `Inspection Progress Overview`, `Findings and Corrective Action Summary`.
- Register columns: `Inspection ID`, `Client`, `Site`, `Auditor`, `Inspection Date`, `Findings`, `Inspection Status`, `Report Status`, `Last Updated`, `Actions`.
- Search across ID/client/site/auditor; filters for client, site, auditor, status, report status, and date range; date/ID/status sorting; pagination/page size; CSV export; clear filters.
- Site labels always combine the real site name and site code; no `site 44`, `site 45`, or `site 189` labels.
- Full detail workspace with tabs: `Overview`, `Inspection Checklist`, `Findings`, `Photographs and Evidence`, `Corrective Actions`, `Inspection Report`, `Activity History`.
- Detail actions use existing endpoints for save, submit, amend, report generation, DOCX download, and report open.
- Helper functions added: `inspectionDateLabel()`, `reloadInspectionDetail()`, `addRegisterFiles()`, `addRegisterCameraFiles()`, `saveDetailInspection()`, `submitDetailInspection()`, `amendDetailInspection()`, `generateDetailReport()`, `downloadDetailDocx()`, `openDetailReport()`.

### `apps\web\src\styles.css`
Added responsive workspace/detail styles for KPI grid, section headers, start form, filters, summary cards, pagination, progress bars, detail metadata, tab strip, record grids, error states, and evidence thumbnails.

## 5. Lifecycle and workflow preservation
- Existing inspection lifecycle statuses were not changed.
- Submission validation, confirmation, status transitions, timestamps, and authorization remain in the original service.
- Submission notification dedupe was retained.
- Report generation and report status remain separate explicit workflows; inspection submission does not auto-generate or issue a report.
- Existing report PDF/DOCX endpoints were reused instead of duplicating report APIs.
- Evidence upload and linking, finding updates, corrective actions, and audit event calls were reused.
- No dummy inspections, findings, actions, or evidence were inserted.
- No new migration was required and no historical records were rewritten or deleted.

## 6. Tests

### Added
- `apps\api\tests\inspections.integration.test.ts`
  - Workspace KPIs and register rows.
  - Invalid filter and invalid date range rejection.
  - Workspace RBAC (`clientAgent` allowed, unrelated role denied).
  - Full detail workspace including checklist, findings, evidence, actions, reports, and activity.
  - Self-service scoping.
  - Start dedupe and force-new behavior.
- `apps\web\tests\inspectionWorkspace.test.ts`
  - Filter encoding and KPI mapping.
  - Detail workspace service loading.

### Fixes found during validation
- RBAC test initially used `hrAgent` and expected `403`; the assertion was corrected to use a permissioned `clientAgent` for the allowed case.
- Detail activity SQL initially queried `ae.created_at`, producing `MySqlError: Unknown column 'ae.created_at' in 'field list'`; it now uses `ae.occurred_at`.
- The activity test initially expected `finding.updated` before that event existed; it now asserts `finding.created`.
- Lint found unused `registerEvidence` state; the state was removed while retaining `listEvidenceRegister()` usage for real register rows.
- Strict typecheck required optional access on mocked fetch calls and report array entries in the new frontend test.

### Results
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run test` — passed:
  - API: `22` files, `158` tests.
  - Web: `15` files, `83` tests.
- `npm run build` — passed.

### Live probes
- `GET http://127.0.0.1:4000/api/health` → `200`.
- `GET http://127.0.0.1:4000/api/inspections/workspace` unauthenticated → `401`.
- `GET http://localhost:5176/` → `200`.

## 7. Build warnings
Warnings are non-blocking and predate this workspace:
- `apps/web/src/services/reports.ts` is dynamically imported by `App.tsx` but also statically imported elsewhere, so Vite does not split it into a separate chunk.
- Main bundle remains above Vite's 500 kB warning threshold: `622.63 kB`, gzip `150.87 kB`.

## 8. Deliberately retained issues
- Submitted inspections without reports remain visible as `Not Generated`; no report was fabricated.
- The only generated report remains in draft status; it is not shown as issued.
- The current dataset has no scheduled-visit-linked inspections, so the scheduled KPI is legitimately `0`.
- Historical discrepancies such as the `249`/`248` inspection-date versus visit-date mismatch and `Kopar Khairane` site label are surfaced correctly from real data; no corrective mutation was applied.
- No commit was made.
