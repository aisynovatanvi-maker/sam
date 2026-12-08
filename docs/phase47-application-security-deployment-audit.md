# Phase 47 — Application Security and Deployment Readiness Audit

**Mode:** Read-only audit. No code, migration, dependency, lockfile, database, or configuration changes were made. The only file created is this report.

**Date:** 2026-11-05
**Scope:** `apps/api`, `apps/web`, `database/migrations`, dependency manifest/lockfile, and existing deployment documentation inside `C:\xampp\htdocs\Site audit management`.
**Explicitly out of scope:** `C:\xampp\htdocs\sce_hrms_core` (reference-only, never inspected), the MariaDB data directory, uploaded employee/client evidence, `.env`, and `browser-test-creds.txt`.

**Method:** Static inspection of the application source, route tables, migration grants, existing tests, and `package-lock.json`; read-only `npm audit --json`. No server was started, no database connection was attempted, no browser session was opened, and no test suite was re-run during Phase 47.

> This report does **not** claim production readiness. Controls marked verified are verified by code inspection only. Nothing here should be read as runtime or browser acceptance evidence.

---

## 1. Executive verdict

The SAM application has a sound structural foundation: server-side sessions with hashed tokens and revocation, bcrypt password hashing, generic authentication errors, per-account lockout, a working role/permission model, Zod validation on most inputs, SHA-256 evidence integrity checks, client-tenant isolation in the portal, a restrictive CORS origin, and Helmet defaults. No critical or high-severity vulnerability was found in a production dependency by `npm audit`.

However, the application is **not release-ready** for three independent reasons:

1. **Authorization defects in the inspection/report domain.** Several endpoints enforce only authentication, or a broad permission, without verifying that the caller owns or may access the specific inspection, finding, corrective action, or evidence record. Two of these allow any authenticated user — including a `client` account — to read or modify records belonging to other users/clients. These are the highest-priority application findings.
2. **CSRF protection is much narrower than documented.** Only logout, check-in, and check-out use `doubleCsrfProtection`. Every other state-changing endpoint is unprotected. `SameSite=Lax` reduces practical exploitability but does not close the gap, and the current implementation binds tokens to `req.ip`, which collapses behind a reverse proxy.
3. **Operational controls cannot be accepted.** The database is stopped after the 2026-11-05 crash, there is no verified restore, no off-machine copy, no MFA, no approved retention policy, no production email, no confirmed hosting runtime, and no authenticated admin/HR browser acceptance. All of those gates remain blocked independently of the code findings.

**Verdict: NOT APPROVED for production or pilot release.** Remediation of the High findings and closure of the database/off-machine/browser gates are prerequisites.

---

## 2. Findings by area

### 2.1 Authorization and tenant isolation (highest priority)

**F-01 — High — Any authenticated user can modify the evidence register.**
`PUT /api/inspections/evidence/:id` in `apps/api/src/modules/inspections/inspections.routes.ts:258-268` uses only `requireAuth`. It accepts `description`, `remark`, and `status` and writes them via `updateEvidenceRegisterEntry` (`inspections.service.ts:239-252`). There is no permission check, no inspection-ownership check, and no tenancy check. A `client` role user, or any unrelated employee, can alter the evidence register entry of any inspection if the numeric ID is known.

**F-02 — High — Any authenticated user can list corrective actions for any finding.**
`GET /api/inspections/findings/:id/actions` (`inspections.routes.ts:201-206`) uses only `requireAuth` and returns `listCorrectiveActions(findingId)`. It does not verify that the caller can read the parent finding or its inspection. This exposes corrective-action content across auditors, clients, and unrelated staff.

**F-03 — High — Finding and corrective-action updates lack inspection ownership checks.**
`PUT /api/inspections/findings/:id` (`inspections.routes.ts:181-189`) and `PUT /api/inspections/corrective-actions/:id` (`inspections.routes.ts:208-216`) require `findings.manage` / `corrective_actions.manage` but do not resolve the parent inspection and call `ownsInspection`. The `auditor` role holds `findings.manage` (migration `008_grant_auditor_findings.sql`) and `corrective_actions.manage` (migration `007_create_inspection_schema.sql:142`), so one auditor can modify another auditor's findings/actions by ID. `audit_manager` has broad access by design; the defect is the missing object-level guard, not the role grant.

**F-04 — High — Evidence can be linked without validating evidence ownership.**
`POST /api/inspections/:id/evidence` (`inspections.routes.ts:233-248`) verifies `ownsInspection` on the inspection, but accepts any `evidenceFileId` and inserts it into `inspection_evidence` without checking that the evidence belongs to the caller, the same visit, or the same employee. This permits cross-tenant/cross-employee evidence linkage and subsequent exposure through the register (`listEvidenceRegister` joins `evidence_files`).

**F-05 — Medium — Corrective-action creation does not validate the finding.**
`POST /api/inspections/findings/:id/actions` (`inspections.routes.ts:192-199`) passes an arbitrary `findingId` into `createCorrectiveAction` without checking that the finding exists or that the caller may access its inspection. The FK prevents orphan rows, but a holder of `corrective_actions.manage` can attach actions to any finding ID.

**F-06 — Medium — No separation of duties in the report lifecycle.**
Report transitions are guarded only by permission (`reports.submit`, `reports.review`, `reports.approve`, `reports.issue` in `reports.routes.ts:48-77`). Nothing prevents one user who holds multiple roles from submitting, approving, and issuing the same revision. The seeded roles separate these duties, but role combination is permitted, so the control is policy-only, not enforced. For audit-grade reports this should be an explicit same-user guard.

**F-07 — Medium — Report creation and submission lack ownership checks.**
`POST /api/reports` requires `reports.create` and checks only that the inspection is `submitted` (`reports.routes.ts:16-30`). `submitRevision` (`reports.service.ts:356-367`) checks revision status only. `auditor` has `reports.create`/`reports.submit`, so any auditor can create or submit a report against another auditor's submitted inspection/revision. Compare inspections, where `ownsInspection` is used.

**F-08 — Medium — Corrections are not restricted to issued reports.**
`createCorrection` (`reports.service.ts:408-447`) checks only that the report and current revision exist. It does not require the report to be `issued`, so a correction revision can be created from `draft`, `submitted`, `changes_requested`, or `approved`, silently resetting the report to `draft`. This undermines the controlled-revision model.

**F-09 — Medium — `reports.read_own` is granted and shown in navigation but not enforced by the API.**
`auditor` receives `reports.read_own` (migration `009_create_report_schema.sql:93`), and `App.tsx:119`/`:263` show the Reports page for `reports.read_own`. But every report read route requires `reports.read` (`reports.routes.ts:8, 32, 39`), which the auditor does not have. The auditor also holds `reports.download`, so a file can be fetched if the revision ID is already known, but the auditor cannot list or view reports. This is both a functional break and evidence that permission semantics are inconsistent.

**F-10 — Medium — `employees.read_self` shows a directory the API refuses.**
The Employees nav is shown for `employees.read` or `employees.read_self` (`App.tsx:256`), but the route calls `listEmployees`, which requires `employees.read` (`employees.routes.ts:24`). An auditor with only `employees.read_self` sees the page and gets an empty/forbidden list. Similar `_self`-vs-`.read` mismatches should be audited across list pages.

### 2.2 CSRF, sessions, and rate limiting

**F-11 — High — CSRF protection covers only three endpoints.**
`doubleCsrfProtection` is applied to logout (`auth.routes.ts:57`), check-in (`checkin.routes.ts:42`), and check-out (`checkin.routes.ts:97`). All other state-changing routes — employees, clients, sites, assignments, visits, leave decisions, inspections, findings, corrective actions, reports, portal account provisioning — rely on the session cookie alone. `docs/auth.md` states "CSRF protection uses a double-submit token for state-changing requests," which overstates the implementation. `SameSite=Lax` blocks most cross-site form POSTs but not same-site/subdomain attackers and is not a complete substitute.

**F-12 — Medium — CSRF token binding and rate limiting collapse behind a reverse proxy.**
`getSessionIdentifier` is `req.ip` (`csrf.ts:7`) and `app.set("trust proxy", ...)` is absent (`app.ts`). Behind a TLS-terminating reverse proxy, every request appears to come from the proxy IP: CSRF tokens become effectively shared across users, and `express-rate-limit` (`auth.routes.ts:12-18`) throttles all users as one client. Misconfiguring `trust proxy` later would instead make `req.ip` spoofable. This must be resolved together with hosting topology.

**F-13 — Medium — Rate limiting is in-memory.**
`express-rate-limit` defaults to an in-process store. Limits reset on restart and are not shared across instances, so any multi-instance deployment bypasses the 5-per-15-minute login limit (RG-04). A shared store or single-instance guarantee is required.

**F-14 — Low — Sessions have no idle timeout and do not rotate.**
Sessions use a fixed 7-day absolute TTL (`session.ts:5`); `touchSession` updates `last_seen_at` only (`session.ts:58-61`). There is no idle expiry, no re-authentication for sensitive actions, and no rotation on privilege change. Password reset deletes sessions (verified in the account flow), which is good, but account/role changes do not.

**F-15 — Low — No MFA or step-up authentication.**
Not implemented for any role, including `sam_administrator`. This is a policy gate (RG-03), not a code defect, but it must be recorded as an unverified control.

**F-16 — Info — Development reset tokens are returned in API responses and rendered in the UI.**
`forgot-password` returns `devToken` when `NODE_ENV !== "production"` (`auth.routes.ts:95`), and `App.tsx:219` displays it. This is acceptable only if production environments are guaranteed to set `NODE_ENV=production`; there is no email delivery path.

### 2.3 Account and employee lifecycle

**F-17 — High — Deactivating an employee does not disable login or revoke sessions.**
`setEmployeeStatus` (`employees.service.ts:197-213`) updates only `employees.employment_status`. The linked `users.account_status` is unchanged, and `revokeAllUserSessions` is not called. `requireAuth` checks `users.account_status` (`middleware/auth.ts:27-32`), not employment status. A deactivated employee can therefore continue logging in and using an existing session until it is explicitly revoked or expires (up to 7 days).

**F-18 — Medium — Employee/account linking is unvalidated and partially out of sync.**
`employeeCreateSchema`/`employeeUpdateSchema` accept an arbitrary `userId` (`employees.service.ts:16`, `:175`), without checking that the user exists, is active, has an appropriate role, or is not already linked to another employee. `updateEmployee` writes `user_id` and `work_email` independently of `users.email`, and ignores `initialPassword`/`accountRole` on update. This allows account/employee mismatch and mis-association. The transactional creation path (employee + account) is otherwise correct.

**F-19 — Medium — Recovery token and account-state weaknesses.**
Activation tokens (24 h) and reset tokens (1 h) are hashed, single-use, and sessions are deleted on reset. However: (a) a new `forgot-password` request or a new provisioning call inserts an additional token row without invalidating earlier rows, so older tokens remain valid until expiry (the admin `generateRecoveryResetLink` path does overwrite its row and invalidate the predecessor); (b) reset/activation sets the account to `active` even if it was deliberately `disabled`; (c) failed-login and lock counters are not reset on password reset. Each can leave an unintended valid credential or unlock path.

**F-20 — Low — Password policy is length-only.**
`hashPassword` enforces a minimum of 8 characters (`password.ts:5-10`); client accounts require 12 at the route. There is no common/breached-password check and no maximum-age or reuse control. Admin/HR can set an employee's initial password, so the policy applies to them as well.

### 2.4 Evidence and file handling

**F-21 — Low — Upload path guard uses a prefix check without a separator.**
`resolveEvidencePath` rejects paths where `fullPath` does not start with `root` (`storage.ts:18`). A sibling directory such as `uploads-evil` would satisfy `startsWith(root)`. Storage keys are server-generated (`evidence/<...>`, `reports/<reportId>/...`), so direct exploitation is unlikely, but the guard should use `path.relative` or compare against `root + path.sep`.

**F-22 — Low — WebP magic-byte validation is incomplete.**
JPEG and PNG signatures are checked; WebP only verifies the `RIFF` container prefix, not the `WEBP` marker at offset 8. A mislabeled RIFF file could pass. Content is served with the stored content type and hash-verified, which limits impact.

**F-23 — Info — EXIF metadata includes GPS and device data; retention is undecided.**
Evidence metadata (`metadata_json`) records camera make/model, timestamps, GPS, dimensions, and orientation. This is useful for audit integrity but is personal data with no approved retention/deletion policy (RG-05). The preservation scope and privacy notice must cover it.

**F-24 — Info — Downloads are not audited.**
Evidence and report downloads do not emit `audit_events`. Creation, review, and issuance are audited; access to sensitive evidence/report files is not.

### 2.5 API robustness and error handling

**F-25 — Medium — Raw exception messages are returned on many 500 responses.**
The global handler suppresses messages in production for `statusCode >= 500` (`error-handler.ts:26-30`), but routes such as `inspections.routes.ts:89, 106, 121, 139, 228`, `checkin.routes.ts:93, 143`, and `reports.routes.ts:28` send their own `{ message: error.message }` with status 500. That bypasses the global suppression and can disclose SQL errors, file paths, or internal state in production.

**F-26 — Medium — Async rejections are not handled by Express 4.**
Route handlers and `requireAuth` are `async` but are registered directly. Express 4 does not catch rejected promises from middleware/handlers, and `index.ts` registers no `unhandledRejection`/`uncaughtException` handler. A database outage (the current state) can produce unhandled rejections, hung requests, or process termination instead of a controlled 503.

**F-27 — Medium — Graceful shutdown is incomplete.**
`shutdown` calls `server.close()` only (`index.ts:10-13`). It does not call `closePool()`, does not stop accepting keep-alive connections with a timeout, and has no forced-exit deadline. In-flight database work may be cut off, and a hung connection can prevent exit.

**F-28 — Medium — Health check does not check the database.**
`GET /api/health` always returns `{ status: "ok" }` (`health.routes.ts:7-14`). It cannot be used as a readiness probe; it reports healthy while MariaDB is stopped. A DB ping (with a short timeout) and a separate liveness/readiness split are needed.

**F-29 — Medium — Storage root depends on the process working directory.**
`getUploadRoot()` resolves `UPLOAD_DIR` against `process.cwd()` (`storage.ts:5-7`). Running the API from a different directory changes the evidence/report location, orphaning existing files. It should resolve against a deployment-configured absolute path or the application root.

### 2.6 Frontend and workflow coverage

**F-30 — Medium — Hardcoded API origin breaks production downloads and images.**
`App.tsx` hardcodes `http://localhost:4000` for evidence links/images (`:541`, `:622`) and report downloads (`:726-727`), while services use `VITE_API_URL`. In a deployed environment these URLs point at the user's own machine; over HTTPS they are blocked as mixed content. Downloads and evidence previews will fail.

**F-31 — Low — `MAX_UPLOAD_SIZE_MB` does not control photo uploads.**
`MAX_UPLOAD_SIZE_MB` (default 10) sizes JSON/urlencoded bodies (`app.ts:34-35`), but multer hardcodes 5 MB (`checkin.routes.ts:12`) and the check-in service enforces its own 5 MB limit. The documentation/config name implies otherwise.

**F-32 — Low — Frontend visit cancellation sends no CSRF token.**
`App.tsx:498` posts to `/api/visits/:id/cancel` with `credentials: "include"` but no `X-CSRF-Token`. It works only because that route is currently outside CSRF protection. Fixing F-11 will break this call unless the frontend is updated in the same change.

**F-33 — Info — Automated coverage is thin and does not target the new findings.**
The web suite has three shell tests (`apps/web/tests/App.test.tsx`). The API suite has 16 files / approximately 91 `it`/`test` cases, including auth, activation/recovery, employees, scheduling, check-in, inspections, reports, and portal isolation. There are no tests for the object-level authorization gaps in F-01..F-05, no CSRF-coverage test, no multi-role separation-of-duties test, and no E2E/browser test. The last full run (85 tests, lint/typecheck/build passing) predates the database crash and was not reproduced in Phase 47.

### 2.7 Dependencies

**F-34 — Info — No production dependency vulnerabilities; 7 moderate dev-only advisories.**
Read-only `npm audit --json` (lockfile v3) reports 7 moderate, 0 high, 0 critical. All 7 trace to `minimatch` `>=7.0.0 <11.0.1` (GHSA-g3hv-75wg-m249, globparts amplification DoS) nested under `@typescript-eslint/typescript-estree`, reached through `typescript-eslint`/`@typescript-eslint/*`. These are lint-time developer dependencies, not runtime. A fix is available (upgrade the TypeScript-ESLint toolchain), but no upgrade was performed because Phase 47 forbids dependency changes.

Resolved runtime versions from `package-lock.json`: express 4.22.3 (manifest `^4.21.1`), multer 2.5.0, mysql2 3.24.6, bcryptjs 3.0.3, csrf-csrf 4.1.0, helmet 8.3.0, zod 4.6.7, pdfkit 0.20.2, docx 9.15.1, exifr 7.1.3, cookie-parser 1.4.7, express-rate-limit 8.7.2; web react 18.3.1, vite 6.4.5, vitest 4.1.12. Root `engines.node` is `>=20`.

**F-35 — Info — Positive control: the database config refuses HRMS-named databases.**
`loadDatabaseConfig` rejects any database name matching `/hrms/i` (`db/config.ts:32-35`), providing a second line of defense against accidentally targeting the reference system.

---

## 3. Evidence references

| Area | Source inspected |
|---|---|
| Authentication | `apps/api/src/modules/auth/auth.routes.ts`, `auth.service.ts`, `apps/api/src/auth/user.ts`, `auth/session.ts`, `auth/password.ts`, `middleware/auth.ts` |
| CSRF | `apps/api/src/middleware/csrf.ts`; application points in `auth.routes.ts`, `checkin.routes.ts` |
| Employee lifecycle | `apps/api/src/modules/employees/employees.routes.ts`, `employees.service.ts` |
| Inspections / evidence register | `apps/api/src/modules/inspections/inspections.routes.ts` (lines 17-28, 93-268), `inspections.service.ts` (lines 209-278) |
| Reports | `apps/api/src/modules/reports/reports.routes.ts`, `reports.service.ts` (lines 272-451) |
| Portal | `apps/api/src/modules/portal/portal.routes.ts`, `portal.service.ts` |
| Check-in / files | `apps/api/src/checkin/checkin.routes.ts`, `checkin.service.ts`, `checkin/storage.ts` |
| App wiring / shutdown | `apps/api/src/app.ts`, `apps/api/src/index.ts`, `middleware/error-handler.ts`, `modules/health/health.routes.ts`, `config/env.ts`, `db/config.ts`, `db/pool.ts` |
| Frontend | `apps/web/src/App.tsx` (lines 85-127, 219, 256-263, 300-364, 498, 541, 622, 699-727), `services/*.ts`, `auth/AuthContext.tsx`, `tests/App.test.tsx` |
| Permissions / schema | `database/migrations/002`, `003`, `004`, `006`, `007`, `008`, `009`, `011`, `013` |
| Deployment docs | `docs/hostinger-readiness.md`, `docs/release-gates.md`, `docs/deployment-runbook.md`, `docs/auth.md`, `docs/database.md`, `docs/pilot-acceptance-plan.md`, `docs/phase14-manual-ui-test-checklist.md`, `docs/retention-policy-decisions.md` |
| Dependencies | `package.json`, `apps/api/package.json`, `apps/web/package.json`, `package-lock.json` (v3), read-only `npm audit --json` |
| Prior phases | `docs/phase44-database-maintenance-plan.md`, `docs/phase45-preservation-report.md`, `docs/phase46-offsite-preservation-plan.md`, `docs/phase41-database-health.md` |

---

## 4. Verified vs unverified controls

### 4.1 Verified by code inspection (not runtime-tested in Phase 47)

| Control | Evidence | Confidence |
|---|---|---|
| Passwords hashed with bcrypt, 12 rounds | `password.ts:3-9` | High |
| Password verification fails closed | `password.ts:12-18` | High |
| Login returns generic errors (no user enumeration) | `auth.routes.ts:39-43`, `auth.service.ts` | High |
| Login rate limit 5 per 15 min | `auth.routes.ts:12-18` | High (single instance) |
| Per-account lockout after repeated failures | `auth.service.ts`, `auth/user.ts` | High |
| Session token: 32 random bytes, SHA-256 stored | `session.ts:4, 14-20` | High |
| Session cookie `HttpOnly`, `SameSite=Lax`, `Secure` in production | `auth.routes.ts:45-52` | High |
| Session revocation and account-status check on each request | `session.ts:37-71`, `middleware/auth.ts:19-38` | High |
| RBAC middleware and seeded role/permission model | `middleware/auth.ts:41-49`, migrations 002-013 | High |
| CSRF double-submit on logout/check-in/check-out | `csrf.ts`, route files | High |
| CSRF production secret required (`JWT_SECRET >= 32`) | `env.ts:48-55`, `csrf.ts:6` | High |
| Client portal isolation by `users.client_id` and `issued` status | `portal.routes.ts`, `portal.service.ts` | High (code) |
| Evidence SHA-256 recorded and re-verified on download | `checkin.routes.ts:172-181`, `checkin.service.ts` | High |
| Evidence download ownership check | `checkin.routes.ts:155-167` | High |
| Check-in/check-out restricted to assigned employee | `checkin.routes.ts:47-54, 102-109` | High |
| JPEG/PNG magic-byte validation; upload size cap | `checkin.service.ts`, `checkin.routes.ts:12` | High (WebP partial, F-22) |
| Zod input validation on major endpoints | route files | Medium-High (route-by-route) |
| CORS restricted to one configured origin with credentials | `app.ts:26-31` | High |
| Helmet default headers enabled | `app.ts:25` | High |
| DB refuses HRMS-named databases | `db/config.ts:32-35` | High |
| No runtime dependency advisories high/critical | `npm audit` | High as of audit date |

### 4.2 Not verified / unknown

| Control | Status | Why |
|---|---|---|
| Any control at runtime | **UNVERIFIED** | MariaDB stopped since the 2026-11-05 crash; API not started in Phase 47 |
| Full test suite, lint, typecheck, build | **UNVERIFIED** | Last green run predates the crash; not re-run in Phase 47 |
| Authenticated admin/HR browser acceptance | **UNVERIFIED** | No admin/HR credentials provided; only an auditor session was inspected earlier |
| Employee creation → login → deactivation end-to-end | **UNVERIFIED** | Blocked by DB and credentials |
| Report lifecycle end-to-end (create→submit→approve→issue→download) | **UNVERIFIED** | DB blocked; UI download URLs additionally broken (F-30) |
| Client portal isolation at runtime | **UNVERIFIED** | DB blocked |
| CSRF enforcement under a real browser | **UNVERIFIED** | Only three routes instrumented |
| Rate limiting behind the real proxy topology | **UNVERIFIED** | Topology unknown (F-12, F-13) |
| MFA | **NOT IMPLEMENTED** | RG-03 |
| Retention/deletion policy | **NOT APPROVED** | RG-05 |
| Production email delivery | **NOT IMPLEMENTED** | Dev-only token display |
| Backup/restore proof | **UNVERIFIED** | No logical backup; no restore test (RG-01/RG-02) |
| Off-machine preservation | **BLOCKED** | Phase 46: no approved destination |
| Hosting runtime compatibility | **UNVERIFIED** | `hostinger-readiness.md` all UNVERIFIED |
| HTTPS/reverse-proxy assumptions | **UNVERIFIED** | No `trust proxy`; no TLS evidence |
| Load/concurrency behavior | **UNVERIFIED** | Not tested |
| Penetration test / SAST / DAST | **NOT PERFORMED** | Only read-only dependency audit |
| Audit-log tamper resistance | **UNVERIFIED** | Audit rows are ordinary DB rows; no hash chain/WORM |

---

## 5. Severity classification

Rubric: **High** = cross-user/cross-tenant read or write, authentication/authorization bypass, or evidence tampering with realistic preconditions; **Medium** = privilege/lifecycle weakness, information disclosure, or a control that fails under the expected deployment; **Low** = defense-in-depth or limited-impact issue; **Info** = observation or positive control.

| ID | Severity | Area | Summary |
|---|---|---|---|
| F-01 | High | Authorization | Any authenticated user can modify evidence register entries |
| F-02 | High | Authorization | Any authenticated user can list corrective actions for any finding |
| F-03 | High | Authorization | Finding/corrective-action updates lack inspection ownership |
| F-04 | High | Authorization | Evidence can be linked without ownership validation |
| F-05 | Medium | Authorization | Corrective-action creation does not validate the finding |
| F-06 | Medium | Reports | No separation of duties across submit/approve/issue |
| F-07 | Medium | Reports | Report creation/submission lack ownership checks |
| F-08 | Medium | Reports | Corrections allowed from non-issued statuses |
| F-09 | Medium | Reports/UI | `reports.read_own` not honored by API |
| F-10 | Medium | Employees/UI | `employees.read_self` shows a directory the API refuses |
| F-11 | High | CSRF | Protection only on logout/check-in/check-out |
| F-12 | Medium | CSRF/limits | `req.ip` binding collapses behind a proxy; limiter keying |
| F-13 | Medium | Rate limiting | In-memory store; resets and is per-instance |
| F-14 | Low | Sessions | No idle timeout or rotation |
| F-15 | Low | Auth policy | No MFA/step-up |
| F-16 | Info | Auth | Dev reset tokens exposed when not production |
| F-17 | High | Lifecycle | Employee deactivation does not disable login/revoke sessions |
| F-18 | Medium | Lifecycle | Unvalidated `userId` linking; email/account drift |
| F-19 | Medium | Recovery | Old tokens remain valid; reset can reactivate disabled accounts |
| F-20 | Low | Passwords | Length-only policy |
| F-21 | Low | Files | Prefix-only path guard (server-generated keys limit impact) |
| F-22 | Low | Files | WebP check validates only `RIFF` |
| F-23 | Info | Privacy | EXIF/GPS stored; retention undecided |
| F-24 | Info | Audit | No download audit events |
| F-25 | Medium | Errors | Route-level 500s leak raw messages |
| F-26 | Medium | Robustness | Unhandled async rejections (Express 4) |
| F-27 | Medium | Shutdown | Pool not closed; no forced-exit deadline |
| F-28 | Medium | Health | Always `ok`; no DB readiness |
| F-29 | Medium | Storage | Upload root depends on `process.cwd()` |
| F-30 | Medium | Frontend | Hardcoded localhost URLs for files/downloads |
| F-31 | Low | Config | `MAX_UPLOAD_SIZE_MB` does not govern multer |
| F-32 | Low | CSRF/UI | Visit-cancel fetch has no CSRF token |
| F-33 | Info | Testing | Thin frontend/API coverage; no E2E |
| F-34 | Info | Dependencies | 7 moderate dev-only minimatch advisories; none runtime |
| F-35 | Info | Positive | DB name guard rejects HRMS databases |

Counts: **6 High, 16 Medium, 7 Low, 6 Info.** No Critical.

---

## 6. Browser acceptance gaps

Phase 47 performed **no** browser verification. The following is the complete gap list, combining earlier Phase 39-40 observations with the current code review. None of these is marked passed.

**Previously observed (auditor session, before the database stopped):**
- Sign-in, dashboard, navigation, Employees page, and responsive layout rendered.
- Employee creation was not possible because the auditor account lacks `employees.manage`.
- No admin/HR session was available.

**Still unverified and now blocked by the stopped database:**
1. Administrator sign-in and dashboard.
2. HR sign-in and employee directory/create/edit/deactivate.
3. Employee creation with initial password → linked account active → employee can sign in.
4. Deactivation → linked account disabled and sessions revoked (currently a known defect, F-17).
5. Client and site creation/search.
6. Leave submission, approval, and schedule-conflict rejection.
7. Assignment/visit scheduling and rescheduling.
8. Check-in with photo and optional GPS; check-out; evidence view/download.
9. Inspection creation, items, findings, corrective actions, verification.
10. Report create → submit → request changes → approve → issue → Word/PDF download (download URLs currently hardcoded, F-30).
11. Report correction and revision history.
12. Client portal: own sites and issued reports only; direct access to another client's report must fail.
13. Unauthorized direct API calls (including the F-01..F-05 endpoints) from each role.
14. CSRF rejection on every mutation (currently only three are protected).
15. Session expiry/logout behavior in a real browser.
16. Mobile viewport usability across all workflows.
17. Error presentation for 4xx/5xx and DB outage.
18. Audit trail visibility for the actions above.

**Browser acceptance verdict: NOT PERFORMED.** No credentials were supplied for admin/HR, and the API/DB are not running.

---

## 7. Hosting-provider questions

These must be answered by the hosting operator before any deployment plan can be accepted. `docs/hostinger-readiness.md` currently marks all of them UNVERIFIED.

1. **Plan and product:** Exactly which Hostinger product/plan is intended (shared, VPS, cloud)? Does it support long-running Node.js processes?
2. **Node.js runtime:** Which LTS versions are available? Can Node 20+ be selected? Is a custom runtime/buildpack allowed?
3. **Process management:** Is PM2/systemd/Passenger provided? Who restarts the process after a crash?
4. **Port and binding:** Is the app port assigned by the platform? Can the API bind to `127.0.0.1` behind the provider proxy, or must it bind `0.0.0.0`?
5. **TLS termination:** Does the provider terminate TLS? Is `X-Forwarded-For` set? Which proxy hops should be trusted (`trust proxy` value)?
6. **Cookies:** With TLS termination, can `Secure` cookies be set while the app itself sees HTTP? (Current code uses `NODE_ENV`, so this should work, but must be confirmed.)
7. **Database engine:** MySQL or MariaDB, and which exact version? Is it managed, and what are the connection limits, max packet size, and `wait_timeout`?
8. **Database access:** Is remote access required/allowed? Is TLS required for the DB connection? Current code does not configure DB TLS.
9. **Secret management:** How are `DB_PASSWORD`, `JWT_SECRET`, and other values injected? Are they visible to other tenants? Is rotation supported?
10. **Persistent storage:** Which paths persist across deploys/restarts? `apps/api/uploads` must persist, and report files live under the same root. What are the quota and backup behavior?
11. **Upload limits:** What are the proxy/body-size limits (nginx `client_max_body_size`, etc.)? They must be ≥5 MB for photos.
12. **Frontend/API routing:** Same origin or separate subdomains? How is SPA fallback configured? Does CORS need to allow credentials from a specific origin?
13. **Build vs artifact:** Build on server or upload a prebuilt artifact? Are dev dependencies available during build only?
14. **Migrations:** Who runs them, with what credentials, and is there an approval gate? Can they be run without `--confirm` bypass?
15. **Instance count:** Single instance or autoscaling/multiple instances? This decides whether the in-memory rate limiter and CSRF secret are acceptable.
16. **Logs and monitoring:** Where do stdout/stderr go? Is log retention available? Can an external uptime probe call `/api/health`?
17. **Backups:** Does the provider back up the database and the persistent volume? What is the retention and restore SLA?
18. **Email:** Is outbound SMTP/API available for password reset and notifications? (Currently no delivery path.)
19. **Timezone:** Is the server UTC? The DB pool sets `timezone: "Z"`; the OS timezone still matters for logs and reports.
20. **Security features:** WAF, DDoS protection, IP allowlisting, and whether they interfere with rate limiting or CSRF cookies.

---

## 8. Database-blocked release gates

The following gates cannot be closed until the database is recovered and a verified backup/restore exists. They are independent of the code findings above.

| Gate | Status | Dependency / note |
|---|---|---|
| RG-01 Database health and recovery configuration | **BLOCKED** | `innodb_force_recovery=1` still set; crash root cause unconfirmed (Phase 43/44). Approvals A1-A11 outstanding. |
| RG-02 Verified backup and restore | **BLOCKED** | No successful logical backup; no isolated restore. Phase 42 dump failed with "Lost connection." |
| Migration state verification | **BLOCKED** | 15 applied / 0 pending was last observed before the crash; cannot re-confirm. |
| Full test suite / lint / typecheck / build | **BLOCKED** | Tests need a live DB; last green run predates the crash. |
| Runtime authorization/tenant-isolation tests | **BLOCKED** | New findings require seeded multi-role fixtures and a live DB. |
| Evidence integrity test at runtime | **BLOCKED** | Hash verification requires DB + files together. |
| Report lifecycle and download test | **BLOCKED** | DB + file storage + frontend URL fix. |
| Off-machine preservation (Phase 46) | **BLOCKED** | Single physical disk; no approved destination; consumer OneDrive not approved; retention/off-site approvals absent. |
| Browser acceptance (admin/HR/client) | **BLOCKED** | DB + credentials + running API/web. |
| Production deployment | **NOT APPROVED** | All of the above, plus hosting answers and MFA/retention/email decisions. |

**Important:** The Phase 45 preservation set (`C:\Users\Bhuvan Malekar\SAM-preservation\phase45_20261105_090655`, 888 files / 115,741,494 bytes) is a cold copy on the same physical disk. It protects against restart-induced changes, not disk failure, and it is not a logical backup or a restore proof.

---

## 9. Prioritized remediation

### P0 — Before any pilot or production exposure (High findings)

1. **Add object-level authorization to inspections.**
   - `PUT /api/inspections/evidence/:id`: require `inspections.update` (or a dedicated `evidence.manage`), resolve the entry's inspection, and call `ownsInspection`; return 404 for entries the caller cannot see.
   - `GET /api/inspections/findings/:id/actions`: resolve the finding's inspection and enforce read access; return 404/403 consistently.
   - `PUT /api/inspections/findings/:id` and `PUT /api/inspections/corrective-actions/:id`: resolve the parent inspection and enforce `ownsInspection` before writing.
   - `POST /api/inspections/findings/:id/actions`: validate the finding and enforce access.
2. **Validate evidence linkage.** In `POST /api/inspections/:id/evidence`, load the evidence, its check-in event, and the visit; require that the evidence belongs to the same employee/visit (or that the caller has `evidence.read` plus an explicit override), and reject mismatches.
3. **Fix employee deactivation.** In `setEmployeeStatus`, when status becomes `inactive`, set the linked `users.account_status = 'disabled'`, revoke all sessions, and audit the change. When reactivated, require an explicit account decision rather than silently re-enabling.
4. **Apply CSRF protection to all state-changing routes.** Mount `doubleCsrfProtection` on the authenticated mutation routers (or globally after body parsing, excluding `GET/HEAD/OPTIONS`), and update the frontend to send `X-CSRF-Token` on every mutation, including visit cancel (F-32). Add a route-inventory test that fails if a mutating route is not covered.

### P1 — Before release candidate sign-off

5. **Report lifecycle guards.** Require report ownership for create/submit; enforce same-user separation of duties for submit vs approve vs issue (or document and enforce a policy flag); restrict `createCorrection` to `issued` reports; make `reports.read_own` functional or remove the grant/nav.
6. **Fix `_self` navigation/API mismatches** (employees, reports, and any other page shown by a `_self` permission).
7. **Harden account linking.** Validate `userId` (exists, active, role allowlist, not already linked), synchronize `users.email` when `workEmail` changes, and decide whether `updateEmployee` should support password/role changes.
8. **Recovery hardening.** Invalidate prior outstanding tokens on new issuance, preserve `disabled` status across reset/activation, and reset lock counters after a successful reset.
9. **Error handling.** Replace route-level `error.message` 500s with stable codes; log the detail server-side. Add an `asyncHandler`/error wrapper or upgrade to a framework path that catches rejections, plus `unhandledRejection`/`uncaughtException` logging.
10. **Shutdown and health.** Call `closePool()` on shutdown with a forced-exit deadline; make `/api/health` perform a bounded DB ping and add separate liveness/readiness endpoints.
11. **Proxy/rate-limit correctness.** Configure `trust proxy` to the exact proxy hop count, bind CSRF identifiers to the session/user rather than raw `req.ip` where possible, and use a shared rate-limit store or guarantee a single instance.
12. **Frontend API origin.** Replace hardcoded `http://localhost:4000` with a single configured base URL for images, downloads, and fetches.
13. **Storage root.** Resolve `UPLOAD_DIR` to an absolute, deployment-configured path; keep it outside the deploy artifact and inside the backup scope.
14. **Path and file validation.** Use `path.relative` for the upload guard; validate the `WEBP` marker at offset 8.

### P2 — Hardening and operational readiness

15. Add idle session timeout and rotation on privilege/role change; consider a shorter TTL for admin sessions.
16. Add download audit events for evidence and reports.
17. Add MFA (or a documented compensating control) for `sam_administrator`, HR, and `audit_manager`; decide RG-03.
18. Approve and implement retention/deletion for EXIF/GPS, evidence, reports, and audit history (RG-05).
19. Add a production email delivery path or formally accept manual reset-link delivery with an approved secure channel.
20. Add automated tests: object-level authorization matrix (per role × per endpoint), CSRF coverage inventory, same-user lifecycle separation, deactivation/login, recovery token invalidation, DB-outage behavior, and download authorization.
21. Add a small E2E/browser suite for the pilot scenarios in `docs/pilot-acceptance-plan.md`.
22. Upgrade the TypeScript-ESLint toolchain to clear the 7 moderate dev advisories; re-run `npm audit` and record the result.

### P3 — Documentation and governance

23. Correct `docs/auth.md` to state exactly which routes are CSRF-protected until F-11 is fixed.
24. Update `docs/hostinger-readiness.md` with answers to Section 7; do not mark anything verified without provider evidence.
25. Update `docs/release-gates.md` with the findings in this report and link each gate to a remediation item.
26. Resolve the database recovery, off-machine preservation, and browser acceptance tracks separately; none of them is closed by this audit.

---

## 10. Read-only attestation

- No application code, migration, package manifest, lockfile, or configuration file was modified.
- No database command was run; MariaDB was not started, stopped, repaired, backed up, or restored.
- No file under the MariaDB data directory or the Phase 45 preservation set was touched.
- `.env` and `browser-test-creds.txt` were not read, printed, or copied.
- No package was installed, upgraded, or removed. `npm audit` was executed read-only against the existing lockfile.
- No browser session was opened and no runtime claim is made.
- The only artifact produced is this document.

**Overall status:** Application security review complete at the code level, with **6 High**, **16 Medium**, **7 Low**, and **6 Info** findings. Release remains **blocked** by the database recovery, off-machine preservation, browser acceptance, MFA/retention/email policy, and hosting-verification tracks.
