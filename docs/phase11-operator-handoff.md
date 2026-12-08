# SAM Phase 11 Operator Handoff

## Database operator actions
- Verify and test a restorable backup of `sam_dev`.
- Review why `innodb_force_recovery=1` is enabled in `C:\xampp\mysql\bin\my.ini`.
- Provide backup date, scope and restore-test evidence.
- Plan a maintenance window before changing recovery settings.

## Business/security approval
- Decide whether MFA is required for controlled pilot.
- Decide whether password reset/recovery is required.
- Approve rate-limiting limitations for single-process pilot.
- Approve retention and privacy policy.

## Hosting operator confirmation
- Confirm Hostinger plan, Node.js runtime, database version, persistent storage, environment-variable handling, HTTPS and process lifecycle.
- Confirm migration and rollback procedures.

## Privacy/retention approval
- Approve retention periods and legal-hold handling.
- Confirm consent/privacy requirements for selfies and GPS.

## Authorized pilot testing
- Execute all scenarios in `docs/pilot-acceptance-plan.md`.
- Record evidence and pass/fail/block status.