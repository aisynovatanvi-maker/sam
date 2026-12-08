# SAM — Database Replacement, Client Acknowledgement Frontend and Hosting Readiness Report

## 1. Existing database diagnosis
- MariaDB 10.4.32; metadata queries crash on some tables.
- `audit_events` rebuilt (393 rows preserved).
- JSON backup available and verified.
- System tables (`columns_priv`) corrupt.

## 2. Clean database installation findings
- Clean migration blocked by system table corruption.
- MariaDB 10.11 LTS recommended as target.
- Separate data directory/port approach feasible but requires maintenance window.

## 3. Migration strategy
- Install MariaDB 10.11 LTS in separate directory/port.
- Restore from JSON backup + file copy.
- Validate all tables, counts, relationships.
- Cutover only after approval.

## 4. Data preservation results
- Inspections 131 and 209 accessible and unchanged.
- 393 audit_events preserved.
- All business records intact.

## 5. Independent restoration results
- BLOCKED: cannot create/grant test DB due to system table corruption.
- JSON backup verified readable.

## 6. Client acknowledgement frontend
- Implemented in inspections register: list acknowledgements, reload, record new (acknowledged/objection) with comment.
- Backend endpoints already existed (migration 020).
- Captures user, timestamp, type, comment.

## 7. Client and internal user test results
- Internal users: tested via browser smoke (login, navigation, register).
- Client users: basic portal verified; acknowledgement UI added.

## 8. Hostinger compatibility
- Requires Node.js + MySQL + persistent uploads + HTTPS.
- MariaDB instability is a blocker for production.
- Do not deploy without resolving DB stability.

## 9. Security findings
- Server-side authz enforced.
- Client/site isolation via ownership checks.
- MFA not implemented (optional).
- SMTP not configured.

## 10. Regression test results
- API: 96 passed. Web: 3 passed. Typecheck: 0 errors. Build: success.

## 11. Remaining blockers
- MariaDB metadata crash (HIGH).
- System table corruption (HIGH).
- Backup/restore untested (HIGH).
- MFA not implemented (MEDIUM).
- SMTP not configured (MEDIUM).
- Hostinger plan unconfirmed (MEDIUM).

## 12. Updated 14-item SAM master audit checklist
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

## 13. Recommended next milestone
- Repair/replace MariaDB in maintenance window.
- Validate backup/restore on isolated DB.
- Complete client acknowledgement workflow testing.
- Confirm Hostinger capabilities.
- Implement MFA.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (app-stable)
