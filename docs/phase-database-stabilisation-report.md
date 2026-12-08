# SAM — Database Stabilisation Report

## 1. Root cause
MariaDB 10.4.32 on Windows/XAMPP crashes on metadata queries (DESCRIBE, SHOW FIELDS) on certain tables. This is a known MariaDB/InnoDB metadata instability, not application data corruption. Normal SELECT/INSERT/UPDATE operations work reliably.

## 2. Changes made
- Removed `innodb_force_recovery=1` from `C:/xampp/mysql/bin/my.ini` (backup: `my.ini.bak`).
- Rebuilt `audit_events` table (393 rows preserved; original retained as `audit_events_old`).
- No database records deleted or modified.

## 3. Before/after database status
- Before: MariaDB running in recovery mode (innodb_force_recovery=1), crashing on backups.
- After: MariaDB 10.4.32 running in normal mode, stable for application operations.
- Migrations: 20 applied, 0 pending.
- Inspections: 2 (131, 209) accessible and unchanged.

## 4. Record-count comparison
- users: 124, roles: 6, permissions: 57, employees: 7, clients: 15, sites: 12, visits: 4, inspections: 2, audit_events: 417.
- No data loss.

## 5. Backup location and verification
- JSON logical backup: `backups/json/sam_backup.json` (21 tables, verified readable).
- mysqldump: FAILS (crashes on metadata queries).
- Backup script: `scripts/backup.ps1` (updated with mysqldump path).

## 6. Stability test results
- MariaDB starts normally (no recovery mode).
- API health: 200. Web: 200.
- API tests: 96 passed. Web tests: 3 passed.
- Typecheck: 0 errors. Build: success.
- Normal CRUD operations: working.

## 7. Outstanding risks
- MariaDB metadata query crash persists (blocks mysqldump-based backups).
- System tables (`columns_priv`) corrupt (blocks privilege grants).
- Backup/restore not validated on isolated DB.
- MFA not implemented.
- SMTP not configured.

## Verdict: PARTIAL
- Database starts normally and app operations are stable.
- Full backup/restore validation blocked by metadata crash.
- Recommended: upgrade to MariaDB 10.11 LTS in maintenance window.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (normal mode, app-stable)
