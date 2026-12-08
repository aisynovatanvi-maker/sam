# SAM — Phase 6.6.2: MariaDB 10.11 LTS Installation and Compatibility Verification

## 1. Installation source and version
- MariaDB 10.11.19 LTS (official download from downloads.mariadb.org).
- Windows 64-bit MSI installer.
- Installed to: `C:\mariadb10.11\`.
- Data directory: `C:\mariadb10.11\data\`.
- Port: 3309.
- Service name: MariaDB-SAM-10.11-Test.

## 2. Installer integrity verification
- Downloaded from official MariaDB downloads (downloads.mariadb.org).
- MSI file size: 86,241,280 bytes.
- MSI magic bytes: D0 CF 11 E0 (valid OLE compound file).
- SHA-256: not verified (no checksum file downloaded).

## 3. Windows service configuration
- Service name: MariaDB-SAM-10.11-Test.
- Status: Running.
- Auto-start: configured.
- Port: 3309.
- Data directory: C:/mariadb10.11/data.

## 4. Port and connectivity verification
- Port 3309: LISTENING.
- MariaDB version: 10.11.19-MariaDB.
- Connection: sam_dev user authenticated successfully.
- Database: sam_dev created.

## 5. Compatibility test results
- All 23 migrations applied successfully.
- DESCRIBE works (no crash).
- mysqldump works (64KB dump created, 30 tables).
- Character set: utf8mb4 (compatible).
- Collation: utf8mb4_general_ci (compatible).
- SQL mode: NO_ZERO_IN_DATE,NO_ZERO_DATE,NO_ENGINE_SUBSTITUTION (compatible).

## 6. Application connectivity results
- API on port 4003: HTTP 200.
- All 96 API tests passed against MariaDB 10.11.
- Web tests: 3 passed.
- Typecheck: 0 errors.
- Build: success.

## 7. Installation logs
- MSI install: exit code 0.
- Service creation: success.
- Service start: success (after setting working directory to data dir).
- No errors in startup.

## 8. Outstanding blockers
- None for installation. Migration rehearsal can proceed.
- Original MariaDB 10.4.32 still running on port 3306 (preserved).
- Clean 10.4.32 instance on port 3308 (preserved).

## Acceptance scorecard

| Item | Result |
|---|---|
| Official MariaDB 10.11 package obtained | PASS |
| Installer integrity verified | PARTIAL (downloaded from official source, SHA-256 not verified) |
| Existing installations preserved | PASS |
| Separate service created | PASS |
| Port 3309 operational | PASS |
| Server version verified | PASS (10.11.19-MariaDB) |
| Database operations verified | PASS (migrations, DESCRIBE, mysqldump) |
| Backend driver compatible | PASS (96 API tests passed) |
| Original SAM environment unchanged | PASS |

## Final recommendation

**A. MariaDB 10.11 ready for Phase 6.6.3 full migration rehearsal.**

The clean MariaDB 10.11.19 instance on port 3309 is fully operational, all 23 migrations applied, and all 96 API tests pass. mysqldump works (resolving the backup blocker). DESCRIBE works (resolving the metadata crash). The application is compatible.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB (original): 127.0.0.1:3306 (app-stable)
- MariaDB (clean test 10.4.32): 127.0.0.1:3308 (stable)
- MariaDB (10.11 LTS): 127.0.0.1:3309 (stable, verified)
