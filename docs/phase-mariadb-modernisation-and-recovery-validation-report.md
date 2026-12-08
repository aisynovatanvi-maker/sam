# SAM — MariaDB Modernisation and Recovery Validation Report

## 1. Database diagnosis
- MariaDB 10.4.32 on Windows/XAMPP.
- Normal SELECT operations work; metadata queries (DESCRIBE/SHOW FIELDS) crash the server.
- Root cause: InnoDB metadata corruption / MariaDB 10.4 bug on Windows.
- `audit_events` table rebuilt (393 rows preserved; original retained as `audit_events_old`).

## 2. Current database condition
- 19 migrations applied, 0 pending.
- Inspections: 2 (131, 209) accessible.
- Visits: 4.
- JSON logical backup: 120 users, 6 roles, 57 permissions, 7 employees, 15 clients, 12 sites, 4 visits, 2 inspections, 393 audit events.
- mysqldump: UNRELIABLE (crashes on metadata queries).

## 3. Upgrade compatibility assessment
- Target: MariaDB 10.6 LTS or 10.11 LTS (supported).
- Compatibility: application uses standard MySQL/InnoDB; should be compatible.
- Blockers: system tables (columns_priv) also corrupt; upgrade may not resolve without repair.

## 4. Recommended target version
- MariaDB 10.11 LTS (longest support).

## 5. Migration and rollback plan
- Requires maintenance window.
- Backup all data (JSON + file copy) before upgrade.
- Install newer MariaDB, migrate data directory or use mysqldump (blocked currently).
- Rollback: restore from backup or revert my.ini.

## 6. Backup integrity results
- JSON backup: PASS (all tables readable, counts verified).
- mysqldump: FAIL (crashes).

## 7. Isolated restore results
- BLOCKED: cannot create/grant privileges on test DB due to corrupt system tables (`columns_priv` error 130).
- Restore not tested.

## 8. Inspection data integrity results
- Inspections 131 and 209 accessible and unchanged.
- audit_events: 393 rows preserved in rebuilt table.

## 9. Audit-event migration verification
- PASS: 393 rows copied to `audit_events_new`, renamed to `audit_events`. Original retained as `audit_events_old`.

## 10. Client acknowledgement workflow recommendation
- Design: add `inspection_acknowledgements` table (inspection_id, user_id, acknowledged_at, comment, report_revision_id).
- Separate from auditor submission and internal approval.
- Immutable history. Implement after DB stabilisation.

## 11. Regression test results
- API: 96 passed. Web: 3 passed. Typecheck: 0 errors. Build: success.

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
| 12 | Database Stability and Reliability | PARTIAL (metadata crash) |
| 13 | Demo Environment | PARTIAL |
| 14 | Hostinger Deployment and Production Readiness | BLOCKED |

## 13. Outstanding blockers and severity
- MariaDB metadata query crash: HIGH (blocks mysqldump, restore testing).
- System table corruption (columns_priv): HIGH.
- MFA not implemented: MEDIUM.
- SMTP not configured: MEDIUM.
- Hostinger plan unconfirmed: MEDIUM.

## 14. Next recommended milestone
- Repair MariaDB system tables and upgrade to MariaDB 10.11 LTS in a maintenance window.
- Validate backup/restore on isolated database.
- Implement client acknowledgement workflow.
- Confirm Hostinger capabilities.
