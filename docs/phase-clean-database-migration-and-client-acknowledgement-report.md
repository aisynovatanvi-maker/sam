# SAM — Clean Database Migration and Client Acknowledgement Report

## 1. Existing database condition
- MariaDB 10.4.32; metadata queries (DESCRIBE/SHOW FIELDS) crash on some tables.
- `audit_events` rebuilt (393 rows preserved; original retained as `audit_events_old`).
- Inspections 131 and 209 accessible.
- JSON logical backup verified (all tables, 19 migrations).

## 2. Backup integrity
- JSON backup: PASS (all tables readable, counts verified).
- mysqldump: FAIL (crashes on metadata queries).

## 3. Target database compatibility
- MariaDB 10.11 LTS recommended.
- Compatibility: standard InnoDB/MySQL; application compatible.
- Blocker: system table corruption (columns_priv) prevents privilege grants; clean install needed.

## 4. Migration details
- Clean migration not performed (blocked by DB instability).
- Plan: install MariaDB 10.11 LTS, migrate via JSON backup + file copy, validate.

## 5. Data integrity comparison
- Not performed (migration blocked).

## 6. Inspection preservation verification
- Inspections 131 and 209 verified accessible and unchanged.

## 7. Audit history verification
- 393 audit_events preserved in rebuilt table.
- New audit events can be inserted (verified by tests).

## 8. Restore test results
- BLOCKED: cannot create test DB / grant privileges due to system table corruption.

## 9. Hostinger compatibility findings
- Requires Node.js + MySQL; persistent uploads; HTTPS.
- MariaDB 10.4 instability is a blocker for production.

## 10. Client acknowledgement implementation
- Migration 020: `inspection_acknowledgements` table (additive).
- Backend: POST/GET `/api/inspections/:id/acknowledgements` (authz via ownsInspection).
- Captures user, timestamp, type (acknowledged/objection), comment, report revision.
- Does not close corrective actions or imply acceptance.

## 11. Regression test results
- API: 16 files, 96 tests passed.
- Web: 1 file, 3 tests passed.
- Typecheck: 0 errors. Build: success.

## 12. Remaining risks and blockers
- MariaDB metadata crash: HIGH.
- System table corruption: HIGH.
- Backup/restore untested: HIGH.
- MFA not implemented: MEDIUM.
- SMTP not configured: MEDIUM.

## 13. Updated 14-item SAM master audit checklist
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

## 14. Next recommended milestone
- Repair/replace MariaDB in maintenance window.
- Validate backup/restore on isolated DB.
- Implement client acknowledgement frontend.
- Confirm Hostinger capabilities.
- Implement MFA.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (app-stable)
