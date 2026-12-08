# SAM Phase 13B Backup and Restore Plan

## Current known facts
- Database: MariaDB 10.4.32
- Active config: `C:\xampp\mysql\bin\my.ini`
- `innodb_force_recovery=1` is enabled.
- SAM database: `sam_dev`
- 11 migrations applied, 0 pending.
- No verified SAM backup or restore evidence exists.

## Backup options under recovery mode
1. Logical dump (`mysqldump`) by an experienced operator.
   - Advantage: portable and readable.
   - Risk: may fail or produce incomplete output if tables are corrupt.
   - Requires: verified credentials, stable service, reviewed command.
2. Physical backup of data directory.
   - Advantage: complete server-level copy.
   - Risk: may copy corrupt pages; requires service coordination and careful handling.
   - Requires: experienced operator and maintenance planning.

## Isolated restore test design
- Use a distinct database name such as `sam_restore_test`.
- Never overwrite `sam_dev`.
- Restore into the test database only.
- Verify table count, foreign keys, migration history and representative non-sensitive counts.
- Record artifact metadata and checksums.
- Do not delete test artifacts without separate approval.

## Preconditions
- Verified backup artifact.
- Operator review of recovery setting.
- Approved maintenance window if needed.
- Documented restore procedure.

## Stop conditions
- Any uncertainty about target database.
- Any error during restore.
- Any sign of corruption or missing data.
- Any request to overwrite an existing database.

## Operator approvals required
1. Approval to create a backup.
2. Approval to perform isolated restore test.
3. Approval to review/change recovery setting.
4. Approval to clean up test artifacts.