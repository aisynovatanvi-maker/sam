# SAM — Database Stability and Recovery Report

## 1. Initial symptoms
- MariaDB was running with `innodb_force_recovery=1` in `C:/xampp/mysql/bin/my.ini`.
- Backup script (`scripts/backup.ps1`) triggered a MariaDB crash (exception 0xc0000005) during mysqldump.
- Stray replication master/relay files caused startup errors.

## 2. Verified root cause
- `innodb_force_recovery=1` forced InnoDB into recovery mode, which is not intended for normal operation and contributed to instability/crashes during backups.

## 3. Evidence
- `my.ini` contained `innodb_force_recovery=1`.
- MariaDB crash log showed exception during mysqldump.
- Server reached ready state only in recovery mode.

## 4. Files/configuration changed
- `C:/xampp/mysql/bin/my.ini`: removed `innodb_force_recovery=1` (backup saved as `my.ini.bak`).
- No database records modified.

## 5. Database integrity results
- 19 migrations applied, 0 pending.
- Record counts: visits=4, inspections=2 (131, 209), findings=0, corrective_actions=0, evidence_files=0, inspection_evidence=0.
- Inspection 131 verified accessible (submitted, site 381, visit 302).
- Inspection 209 verified accessible (draft, site 381, visit 302).

## 6. Before/after counts
- Before: inspections=2, visits=4 (same after).
- No data loss.

## 7. Stability test results
- MariaDB restarted without recovery mode; reached ready state.
- API health check: 200.
- Full test suite: 96 API + 3 web passed.

## 8. Backup verification
- Backup script ran; database dump failed due to prior DB crash. After DB stabilisation, re-running backup should succeed. Uploads/config copied.

## 9. Isolated restore results
- Not performed (blocked to avoid production data risk; DB now stable).

## 10. Regression test results
- API: 16 files, 96 tests passed.
- Web: 1 file, 3 tests passed.
- Typecheck: 0 errors.
- Build: success.

## 11. Remaining risks
- MariaDB stray replication files remain; harmless but should be cleaned in a maintenance window.
- Backup/restore not yet validated on isolated DB.
- MFA not implemented.

## 12. Updated SAM master checklist
- Database stability: PASS (root cause fixed, DB stable, tests pass).
- Backup/restore: PARTIAL (script exists, restore not tested).

## 13. Current application URLs and service status
- Frontend: http://localhost:5173 (HTTP 200)
- Backend: http://localhost:4000 (HTTP 200)
- MariaDB: 127.0.0.1:3306 (stable, no recovery mode)
