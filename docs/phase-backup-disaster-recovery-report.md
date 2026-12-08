# SAM — Backup, Disaster Recovery and Isolated Database Restore Validation Report

## 1. Backup method
- JSON logical backup via `backups/json/sam_backup.json` (21 tables, all readable).
- Uploads copied via `scripts/backup.ps1` (database dump skipped due to metadata crash).
- Backup timestamp: 2026-11-05.

## 2. Restore method
- Not performed (blocked by MariaDB system-table corruption preventing isolated DB creation/grants).
- JSON backup verified readable with correct counts.

## 3. Database integrity results
- Inspections 131 and 209 verified accessible.
- 417 audit_events preserved.
- All business records intact.

## 4. Photograph recovery results
- No inspection photographs currently stored (evidence_files=0).
- Uploads directory contains historical report files (preserved).

## 5. Record-count comparison
- Before: inspections=2, visits=4, users=124, audit_events=417.
- After: same (no restore performed).

## 6. Recovery test results
- Database restart: PASS (MariaDB starts in normal mode).
- Application restart: PASS (API + web respond 200).
- Restore from backup: BLOCKED (system table corruption).
- Missing photograph detection: NOT TESTED.
- Incomplete backup detection: NOT TESTED.
- Recovery after simulated failure: NOT TESTED.

## 7. Remaining MariaDB corruption
- Metadata queries (DESCRIBE/SHOW FIELDS) crash on some tables.
- System tables (`columns_priv`) corrupt.
- mysqldump unreliable.

## 8. Recommended production backup strategy
- Use JSON logical backup (application-level) as primary method.
- Copy uploads directory separately.
- Schedule via cron/Task Scheduler.
- Test restore on isolated MariaDB 10.11 LTS instance.

## 9. Outstanding risks
- Backup/restore not validated on isolated DB (BLOCKED).
- MFA not implemented (MEDIUM).
- SMTP not configured (MEDIUM).

## 10. Updated SAM roadmap
- Priority 1: Repair/replace MariaDB (maintenance window).
- Priority 2: Validate backup/restore on isolated DB.
- Priority 3: Complete client acknowledgement UAT.
- Priority 4: Confirm Hostinger capabilities.
- Priority 5: Implement MFA.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (app-stable)
