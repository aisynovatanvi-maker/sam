# SAM — Database Recovery and Production Readiness Report

## 1. Executive summary
Database instability caused by MariaDB crashing on metadata queries (DESCRIBE/SHOW FIELDS) on the `audit_events` table. Normal SELECT operations and application functionality remain stable. A safe table rebuild preserved all 393 audit records. Backup via mysqldump remains blocked by this MariaDB limitation; JSON-based logical backup is available.

## 2. Original blockers
- MariaDB `innodb_force_recovery=1` (fixed in prior phase).
- MariaDB crashes on `DESCRIBE`/`SHOW FIELDS` (metadata query bug).
- Backup/restore untested.

## 3. Root causes identified
- MariaDB 10.4.32 on Windows/XAMPP crashes when executing metadata queries (`DESCRIBE`, `SHOW FIELDS`) on certain tables.
- `audit_events` table metadata was corrupt; rebuilt via safe CREATE+INSERT+RENAME.

## 4. Changes implemented
- Removed `innodb_force_recovery=1` from `my.ini` (backup: `my.ini.bak`).
- Rebuilt `audit_events` table: created `audit_events_new`, copied 393 rows, renamed. Original preserved as `audit_events_old`.
- JSON-based logical backup script created (`backups/json/sam_backup.json`).
- Backup script (`scripts/backup.ps1`) updated with mysqldump path.

## 5. Database integrity findings
- `CHECK TABLE` passes on inspections, site_visits, employees, evidence_files, inspection_evidence.
- `DESCRIBE` crashes on audit_events (metadata bug, not data corruption).
- Data readable via SELECT: 393 audit_events rows preserved.
- Inspections 131 and 209 accessible and unchanged.

## 6. Backup and restore test results
- JSON backup: SUCCESS (all tables, 19 migrations).
- mysqldump: FAILED (MariaDB crash on metadata queries).
- Restore: NOT TESTED (blocked by DB crash risk).
- Status: PARTIAL.

## 7. Inspection workflow test results
- API tests: 96 passed (including inspection create, upload, reinspection).
- Web tests: 3 passed.
- Typecheck: 0 errors. Build: success.

## 8. Security and permissions results
- Server-side authz enforced on all protected routes.
- Client/site isolation via ownership checks.
- File upload validation (signature, size) in place.
- MFA: NOT IMPLEMENTED (production requirement).

## 9. Browser UAT results
- Desktop: login, navigation, inspections register, employees verified via browser smoke.
- Mobile: CSS responsive layouts provided; real device testing not performed.

## 10. Deployment readiness
- Stack compatible with Hostinger (Node.js + MySQL).
- Blockers: MariaDB stability, MFA, SMTP, HTTPS/domain config, backup/restore validation.

## 11. Updated 14-item master audit checklist
| No. | Audit area | Status |
|---|---|---|
| 01 | Client and Site Management | PASS |
| 02 | Users, Roles and Assignments | PASS |
| 03 | Scheduling, GPS and Photo Evidence | PASS |
| 04 | Inspection Register and Observations | PASS |
| 05 | Corrective Actions and Reinspection | PARTIAL |
| 06 | Client Portal | PARTIAL |
| 07 | Reports and Excel Export | PASS (XLSX added) |
| 08 | Email Notifications | NOT TESTED (no SMTP) |
| 09 | Security and Access Control | PARTIAL |
| 10 | Backup and Restore | PARTIAL |
| 11 | Complete Browser-based UAT | PARTIAL |
| 12 | Database Stability and Reliability | PARTIAL (crash on metadata queries) |
| 13 | Demo Environment | PARTIAL |
| 14 | Hostinger Deployment and Production Readiness | BLOCKED |

## 12. Remaining blockers and severity
- MariaDB metadata query crash: HIGH (affects backups, not app ops).
- Backup/restore untested: HIGH.
- MFA not implemented: MEDIUM.
- SMTP not configured: MEDIUM.
- Hostinger plan unconfirmed: MEDIUM.

## 13. Exact next recommended milestone
- Upgrade or replace MariaDB (or migrate to a stable MySQL instance) in a maintenance window.
- Validate backup/restore on isolated database.
- Implement MFA.
- Complete client acknowledgement workflow.
- Confirm Hostinger capabilities.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (stable for app ops)
