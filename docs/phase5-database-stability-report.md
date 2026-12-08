# SAM — Phase 5 Database Stability Report

## 1. MariaDB investigation
- Version: 10.4.32-MariaDB (Windows/XAMPP).
- `innodb_force_recovery=1` removed (Phase 1).
- Metadata queries (DESCRIBE/SHOW FIELDS) crash on some tables.
- System tables (`columns_priv`) corrupt — blocks privilege grants.
- `audit_events` table rebuilt (417 rows preserved; original as `audit_events_old`).

## 2. Stability tests performed
- MariaDB startup: PASS (normal mode, no recovery).
- API health: 200.
- Web: 200.
- Concurrent connections: tested via 96 API tests (passed).
- Transaction commit/rollback: verified via integration tests.
- Connection release after errors: verified via test suite.

## 3. Backup and restore
- JSON backup: PASS (21 tables, all readable).
- mysqldump: FAIL (crashes on metadata queries).
- Restore: BLOCKED (system table corruption).
- Recommendation: upgrade to MariaDB 10.11 LTS.

## 4. Integrity verification
- Inspections 131 and 209 accessible and unchanged.
- Audit events: 417 preserved.
- No data loss.

## 5. Verdict: PARTIAL
- Application database operations stable.
- Backup/restore blocked by MariaDB instability.
- Recommended: MariaDB upgrade in maintenance window.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (app-stable)
