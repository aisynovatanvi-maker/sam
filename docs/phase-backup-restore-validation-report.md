# SAM — Backup and Restore Validation Report

## 1. Backup procedure
- JSON-based logical backup via `backups/json/sam_backup.json` (all tables read via app pool).
- Uploads copied manually to backup directory.
- Standard mysqldump attempted but crashes MariaDB (instability).

## 2. Backup integrity results
- JSON backup created successfully: 120 users, 6 roles, 57 permissions, 143 role_permissions, 119 user_roles, 7 employees, 15 clients, 12 sites, 4 assignments, 4 visits, 2 inspections, 0 findings, 0 corrective actions, 0 evidence, 19 migrations.
- mysqldump-based backup failed due to MariaDB crash.

## 3. Restored database name
- Not performed (blocked by DB instability).

## 4. Restored upload directory
- Not performed.

## 5. Before/after record counts
- Before: inspections=2, visits=4. After: same (no restore performed).

## 6. Inspection 131 and 209 verification
- Both accessible in sam_dev (verified before backup).

## 7. Photograph integrity results
- No photographs currently stored in DB (evidence_files=0).

## 8. Application-level recovery results
- Not tested (restore blocked).

## 9. Tests executed
- API: 96 passed, Web: 3 passed, Typecheck: 0 errors, Build: success.
- DB stability: MariaDB crashes during mysqldump; stable during normal app operations.

## 10. Remaining risks
- MariaDB instability during full-table scans/mysqldump (underlying InnoDB corruption likely).
- Backup/restore not validated on isolated DB.
- Restore procedure untested.

## Backup verification: PARTIAL
## Restore validation: BLOCKED
