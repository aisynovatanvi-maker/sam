# SAM Deployment Runbook (Proposed)

## Pre-release
- Verify and test database backup restore.
- Validate production environment variables.
- Install dependencies from lockfile.
- Run lint, typecheck, build and tests.
- Review migration status and SQL.

## Release
- Apply approved migrations.
- Start API process.
- Deploy frontend build.
- Run smoke tests: health, login, core workflows.

## Rollback
- Application rollback may not reverse schema changes or newly written data.
- Database rollback requires a tested restore procedure.
- Keep prior report/evidence files and backups.

## Monitoring
- Review logs and health endpoint.
- Confirm audit events are written.
- Confirm file storage persistence.

## Incident escalation
- Rotate credentials if exposure suspected.
- Preserve audit logs and evidence.