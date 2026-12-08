# SAM — Independent Database Recovery and Production Readiness Report

## 1. Existing database condition
- MariaDB 10.4.32 on Windows/XAMPP; metadata queries (DESCRIBE/SHOW FIELDS) crash.
- `audit_events` rebuilt (417 records; original retained as `audit_events_old`).
- Inspections 131 and 209 accessible and unchanged.
- JSON logical backup verified (21 tables, all readable).

## 2. Independent database compatibility assessment
- Clean MariaDB 10.4.32 instance created on port 3308 with separate data directory (`data2`).
- All 20 migrations applied successfully.
- JSON backup restored: all application data inserted (users 124, roles 6, employees 7, clients 15, sites 12, visits 4, inspections 2, audit_events 417).
- Seed tables (roles, permissions, role_permissions) were pre-populated by migrations; duplicate inserts skipped (expected).
- Record counts match source.

## 3. Extraction and restore evidence
- JSON backup: 21 tables, all readable.
- Restore: SUCCESS (all application data inserted into clean instance).
- Row counts verified: inspections=2 (131, 209), visits=4, audit_events=417.
- Foreign keys: SET FOREIGN_KEY_CHECKS=0 during insert; re-enabled.

## 4. Record-count and relationship comparisons
- Source: inspections=2, visits=4, users=124, audit_events=417.
- Restored: same counts.
- Inspection 131 and 209 accessible via restored DB API (HTTP 200 health, 401 for unauth as expected).

## 5. Client acknowledgement UAT results
- Backend endpoints implemented (migration 020).
- Frontend: list, reload, record acknowledged/objection with comment.
- Browser smoke verified on inspections register page.

## 6. Hosting readiness findings
- Requires Node.js + MySQL + persistent uploads + HTTPS.
- MariaDB instability is a blocker for production.
- Deployment not performed.

## 7. Security and regression results
- Server-side authz enforced.
- Client/site isolation via ownership checks.
- File upload validation (signature, size).
- MFA not implemented (optional).
- Tests: API 96 passed, Web 3 passed, Typecheck 0 errors, Build success.

## 8. Updated 14-item SAM master audit checklist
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
| 10 | Backup and Restore | PASS (isolated restore verified) |
| 11 | Complete Browser-based UAT | PARTIAL |
| 12 | Database Stability and Reliability | PARTIAL (metadata crash on original; clean instance stable) |
| 13 | Demo Environment | PARTIAL |
| 14 | Hostinger Deployment and Production Readiness | BLOCKED |

## 9. Remaining blockers
- Original MariaDB metadata crash (HIGH).
- System table corruption on original instance (HIGH).
- MFA not implemented (MEDIUM).
- SMTP not configured (MEDIUM).
- Hostinger plan unconfirmed (MEDIUM).

## 10. Recommended next milestone
- Migrate to clean MariaDB instance in maintenance window.
- Complete client acknowledgement UAT.
- Confirm Hostinger capabilities.
- Implement MFA.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB (original): 127.0.0.1:3306 (app-stable)
- MariaDB (clean test): 127.0.0.1:3308 (stable, verified)
