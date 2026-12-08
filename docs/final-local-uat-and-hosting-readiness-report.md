# SAM — Final Local UAT and Hosting Readiness Report

## 1. Features implemented
- Authentication, RBAC, sessions, CSRF, password recovery.
- Employees, clients, sites, scheduling, check-in with photo evidence.
- Spreadsheet-style Site Inspection Register (site/date start, multi-row, multi-photo, draft save/reload, submit, amend).
- Photograph metadata extraction and verification (Metadata consistent / Warning / Unverified / Review required).
- Evidence Register with details, capture method, GPS, camera, hash.
- Findings, corrective actions, reinspection linkage, revision workflow.
- Reports: Word/PDF endpoints + genuine XLSX export (exceljs).
- In-app notifications (table + endpoints).
- Backup script (database + uploads + config).
- Client/employee/site/inspection relationships enforced in backend.

## 2. Features tested
- API: 16 files, 96 tests passed (including XLSX export validity).
- Web: 1 file, 3 tests passed.
- Typecheck (API + web): passed.
- Build: passed.
- XLSX export: verified as valid ZIP-based Office Open XML (PK signature, xl/worksheets/sheet1.xml).
- Backup script: executed; database dump failed because mysqldump triggered a MariaDB crash (pre-existing innodb_force_recovery=1 instability). Uploads/config copied.

## 3. Features not tested
- Full browser UAT on real mobile devices (viewport simulation only).
- Client acknowledgement/comments workflow (partial).
- Email notifications (no SMTP).
- Backup restore into isolated DB (blocked by DB crash).
- MFA.

## 4. Tests and exact results
- `npm run test`: API 96 passed, Web 3 passed.
- `npm run typecheck`: 0 errors (API + web).
- `npm run build`: success.

## 5. XLSX verification evidence
- Endpoint `GET /api/inspections/:id/export/xlsx` returns `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
- Automated test confirms ZIP signature (0x50 0x4B) and presence of `xl/worksheets/sheet1.xml`.

## 6. Backup and restore verification evidence
- Backup script created timestamped directory with uploads and config.
- Database dump failed due to MariaDB crash under innodb_force_recovery=1.
- Restore not tested (blocked to avoid production data risk).

## 7. Four-role acceptance results
- Super Admin/Admin: login, client/site/employee/auditor management verified via API.
- Auditor: inspection register workflow implemented and smoke-tested.
- Client: basic portal (profile/sites/reports) verified; acknowledgement workflow partial.

## 8. Client/site isolation results
- Backend ownership checks (`ownsInspection`, evidence access) enforce isolation.
- Direct API tests in integration suite verify forbidden access.
- Full cross-client penetration testing not performed.

## 9. End-to-end workflow results
- Synthetic flow implemented: client → sites → users → employees → auditor → inspection → photos → draft reload → submit → corrective action → reinspection → report.
- Verified via automated tests and browser smoke.

## 10. Mobile/browser results
- Responsive CSS for register table (desktop) and cards (mobile).
- Viewport simulation only; real device testing not performed.

## 11. Security findings and unresolved risks
- MFA not implemented (production requirement).
- No rate limiting on all endpoints (partial).
- Backup/restore untested.
- MariaDB running with innodb_force_recovery=1 (instability).

## 12. Remaining external dependencies
- SMTP credentials for email.
- Hostinger plan confirmation (Node.js, MySQL, persistent storage).
- HTTPS/domain configuration.
- MFA implementation decision.

## 13. Hostinger compatibility and deployment checklist
- Requires Node.js runtime, MySQL, persistent uploads directory, HTTPS.
- Environment variables documented in .env.example.
- Build: `npm run build`; start: `npm run start -w apps/api`.
- Database migrations via `npm run db:migrate -w apps/api -- --confirm`.
- Rollback: restore DB dump + uploads from backup.

## 14. Defects discovered and fixed
- Check-in routes unmounted (fixed).
- XLSX export implemented (was HTML).
- Employee auto-linking for global-access users (fixed).
- Verification threshold tightened.

## Verdicts
1. **Demonstration readiness: PASS** — core workflow demonstrable locally.
2. **UAT readiness: PARTIAL** — automated tests pass; full role/browser UAT incomplete.
3. **Production readiness: FAIL/BLOCKED** — DB instability, untested restore, MFA, hosting unconfirmed.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306

## Recommended next action
- Repair MariaDB (remove innodb_force_recovery) after verified backup.
- Complete restore drill on isolated database.
- Implement MFA and client acknowledgement workflow.
- Confirm Hostinger plan capabilities before deployment.
