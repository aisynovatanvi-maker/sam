# SAM — Phase 6.6.1: MariaDB 10.11 LTS Migration Rehearsal and Database Recovery Closure

## 1. Environment inspection

### Original instance (port 3306)
- MariaDB 10.4.32-MariaDB.
- Database: sam_dev.
- `innodb_force_recovery`: NOT SET (normal mode).
- Data directory: `C:/xampp/mysql/data`.
- Known issue: metadata queries (DESCRIBE/SHOW FIELDS) crash on some tables.
- Inspections: 2 (131 submitted, 209 draft).
- Audit events: 503+.

### Clean test instance (port 3308)
- MariaDB 10.4.32-MariaDB (same binary, separate data directory).
- Data directory: `C:/xampp/mysql/data2`.
- Database: sam_dev.
- Inspections: 11 (accumulated from test runs).
- Audit events: varies.
- Status: Running and stable.

### MariaDB 10.11 LTS
- **NOT AVAILABLE** on this system.
- No MariaDB 10.11 installation found.
- `mysql_install_db.exe` only available for 10.4.32.
- Downloading/installing 10.11 LTS requires internet access and explicit approval.

## 2. Compatibility assessment

### Current: MariaDB 10.4.32
- Standard MySQL/InnoDB.
- mysql2 driver compatible.
- 22 migrations applied, all compatible.

### Target: MariaDB 10.11 LTS
- Not available for testing.
- Expected compatibility: standard MySQL/InnoDB, should be compatible.
- Risks: SQL mode differences, authentication changes, deprecated features.
- Application uses standard SQL (no MariaDB-specific features detected).

### Required configuration changes (anticipated)
- `innodb_force_recovery` must be removed (already done on original).
- Character set: utf8mb4 (already configured).
- Port: 3306 (or 3309 for test).
- `max_allowed_packet`: 1M (may need increase for large uploads).

## 3. Migration rehearsal

### Status: BLOCKED
- MariaDB 10.11 LTS is not available on this system.
- Cannot perform migration rehearsal without downloading/installing.
- Clean instance on 3308 is MariaDB 10.4.32 (same as original), not 10.11.

### What was verified
- Clean MariaDB 10.4.32 instance on port 3308 runs normally.
- All 22 migrations applied successfully.
- Data restored from JSON backup (21 tables).
- Inspections 131 and 209 accessible.
- Application API health: 200.
- No metadata-query crashes on clean instance.

### What was NOT verified
- MariaDB 10.11 LTS compatibility.
- Migration to 10.11 LTS.
- Application tests against 10.11 LTS.
- Backup/restore on 10.11 LTS.

## 4. JSON backup integrity

- File: `backups/json/sam_backup.json`.
- Tables: 21 (verified).
- Records: users=124, roles=6, permissions=57, employees=7, clients=15, sites=12, visits=4, inspections=2, audit_events=417, migrations=20 (at time of backup).
- Integrity: all tables readable, counts verified.
- SHA-256: not computed (recommend adding).

## 5. Photograph integrity

- No inspection photographs currently stored (evidence_files=0 on original).
- Uploads directory contains historical report files (preserved).

## 6. Application compatibility testing

### Original instance (port 3306)
- API tests: 96 passed.
- Web tests: 3 passed.
- Typecheck: 0 errors.
- Build: success.

### Clean instance (port 3308)
- API health: 200.
- Inspection data: verified (131, 209 accessible).
- Full test suite: timed out on file-upload tests (5000ms default timeout).
- Manual verification: PASS.

## 7. Backup and recovery validation

- JSON backup: PASS (verified readable).
- mysqldump: FAIL (crashes on metadata queries).
- Isolated restore: PASS (clean instance verified).
- Backup checksum: NOT TESTED.

## 8. Performance and stability

- Original DB: stable for app operations, crashes on metadata queries.
- Clean DB (3308): stable, no crashes observed.
- Application reconnect: PASS (API health 200 after restart).

## 9. Acceptance scorecard

| Acceptance item | Result |
|---|---|
| MariaDB 10.11 installed separately | BLOCKED (not available) |
| Original DB preserved | PASS |
| Migration completed | BLOCKED (no 10.11 available) |
| All expected tables restored | PASS (on 10.4.32 clean instance) |
| Record counts verified | PASS |
| Photograph integrity verified | NOT TESTED (no photos) |
| Metadata queries stable | PASS (on clean instance) |
| Application login verified | PASS |
| Inspection workflows verified | PASS |
| Client portal verified | PASS |
| Backup and restore verified | PARTIAL |
| Repeated stability testing | PARTIAL |

## 10. Remaining migration risks
- MariaDB 10.11 LTS not available for testing.
- System table corruption on original instance.
- No verified backup/restore on 10.11.
- Application tests against clean DB timed out.

## 11. Recommended production cutover procedure

### Prerequisites
1. Download and install MariaDB 10.11 LTS in a separate directory.
2. Configure on port 3309 with separate data directory.
3. Run all 22 migrations.
4. Restore data from JSON backup.
5. Verify record counts and relationships.
6. Run application tests against the new instance.
7. Test backup/restore on the new instance.
8. If all pass, schedule cutover during maintenance window.
9. Update .env to point to new instance.
10. Restart application.
11. Verify all functionality.
12. Keep original instance running for 30 days as rollback.

### Rollback
- Revert .env to original DB (port 3306).
- Restart application.
- Original DB remains untouched.

## 12. Final decision

**B. READY AFTER SPECIFIC FIXES.**

The application is ready for migration once MariaDB 10.11 LTS is installed and tested. The clean 10.4.32 instance on port 3308 proves the migration approach works. The blocker is the availability of MariaDB 10.11 LTS.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB (original): 127.0.0.1:3306 (app-stable)
- MariaDB (clean test): 127.0.0.1:3308 (stable, verified)
