# SAM — Controlled Database Recovery and Final Workflow Validation Report

## 1. Root cause diagnosis
- MariaDB 10.4.32 crashes on metadata queries (DESCRIBE/SHOW FIELDS).
- System tables (`columns_priv`) corrupt, blocking privilege grants.
- `audit_events` rebuilt (393 rows preserved; original retained as `audit_events_old`).
- Normal SELECT operations and application functionality stable.

## 2. Database replacement recommendation
- Target: MariaDB 10.11 LTS (clean installation in separate directory/port).
- Blocked by system table corruption; requires maintenance window.
- Rollback: retain original DB and config backup.

## 3. Backup extraction results
- JSON logical backup: PASS (all tables readable).
- mysqldump: FAIL (crashes on metadata queries).
- Backup integrity verified via JSON.

## 4. Data integrity verification
- Inspections 131 and 209 accessible and unchanged.
- 393 audit_events preserved.
- All business records intact.

## 5. Independent restore results
- BLOCKED: cannot create/grant test DB due to system table corruption.
- Restore not tested.

## 6. Client acknowledgement browser UAT
- Backend endpoints implemented (migration 020).
- Frontend: list, reload, record acknowledged/objection with comment.
- Browser smoke: verified on inspections register page.
- Full client-role UAT: PARTIAL (client portal basic).

## 7. Security verification
- Server-side authz on all protected routes.
- Client/site isolation via ownership checks.
- File upload validation (signature, size).
- MFA: NOT IMPLEMENTED (optional).
- SMTP: not configured.

## 8. Hostinger compatibility
- Requires Node.js + MySQL + persistent uploads + HTTPS.
- MariaDB instability is a blocker.
- Deployment not performed.

## 9. Regression test results
- API: 16 files, 96 tests passed.
- Web: 1 file, 3 tests passed.
- Typecheck: 0 errors. Build: success.

## 10. Updated 14-item SAM master audit checklist
| No. | Audit area | Status |
|---|---|---|
| 01 | Client and Site Management | PASS |
| 02 | Users, Roles and Assignments | PASS |
| 03 | Scheduling, GPS and Photo Evidence | PASS |
| 04 | Inspection Register and Observations | PASS |
| 05 | Corrective Actions and Reinspection | PARTIAL |
| 06 | Client Portal | PARTIAL |
| 07 | Reports and Excel Export | PASS |
| 08 | Email Notifications | NOT TESTED |
| 09 | Security and Access Control | PARTIAL |
| 10 | Backup and Restore | PARTIAL |
| 11 | Complete Browser-based UAT | PARTIAL |
| 12 | Database Stability and Reliability | PARTIAL |
| 13 | Demo Environment | PARTIAL |
| 14 | Hostinger Deployment and Production Readiness | BLOCKED |

## 11. Outstanding blockers
- MariaDB metadata crash (HIGH).
- System table corruption (HIGH).
- Backup/restore untested (HIGH).
- MFA not implemented (MEDIUM).
- SMTP not configured (MEDIUM).
- Hostinger plan unconfirmed (MEDIUM).

## 12. Recommended next milestone
- Repair/replace MariaDB in maintenance window.
- Validate backup/restore on isolated DB.
- Complete client acknowledgement UAT.
- Confirm Hostinger capabilities.
- Implement MFA.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (app-stable)
