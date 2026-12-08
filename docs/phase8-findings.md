# SAM Phase 8 — Production Hardening and Readiness Findings

## Baseline
- Repository: `C:\xampp\htdocs\Site audit management`
- Branch: `master`
- Commits: none yet (all work uncommitted)
- Node.js: v25.5.0 (local development; production target should be a supported LTS)
- npm: 11.8.0
- Database: MariaDB 10.4.32 (XAMPP), dedicated `sam_dev`

## Automated checks
- `npm run lint`: passed
- `npm run typecheck`: passed
- `npm run build`: passed
- `npm run test`: 64 tests passed (62 API, 2 Web)
- `npm run db:status`: 11 migrations applied, 0 pending
- `npm audit`: 11 moderate, 0 high, 0 critical (development tooling only)

## Confirmed strengths
- Independent SAM database and migrations.
- Server-enforced authentication, sessions, CSRF and RBAC.
- Object-level authorization and tenant isolation for client portal.
- Check-in evidence with server-side hashing and authorized downloads.
- Report generation with immutable issued revisions.
- Audit events for security and business operations.

## Open risks
- Critical: MariaDB `innodb_force_recovery=1` is enabled in `C:\xampp\mysql\bin\my.ini`; requires operator review and backup verification.
- High: Rate limiting is in-memory and not suitable for multi-instance production without a shared store.
- High: No MFA or password-reset workflow.
- Medium: Retention/deletion policy for evidence and reports is undefined.
- Medium: 11 moderate dev-only `minimatch` advisories remain due to upstream dependency constraints.
- Medium: Hostinger Node.js, MySQL, storage and process-management capabilities are unverified.
- Low: Provisional report template; company branding not yet supplied.

## Hostinger verification checklist
- Supported Node.js runtime and version.
- Persistent Node.js process and startup mechanism.
- Port/host binding expectations.
- Database engine/version and connection limits.
- Environment-variable and secret management.
- HTTPS and secure-cookie behavior.
- Reverse proxy and frontend/API routing.
- Persistent writable storage for uploads/reports.
- File size limits, disk quotas, backups and restore.
- Process restart, health checks and logging.
- Migration execution during release.
- CORS/CSRF allowed origins.

## Operator actions required
- Verify and back up MariaDB before changing `innodb_force_recovery`.
- Provide company report template and branding.
- Confirm approval authority and role separation policy.
- Define retention and backup objectives.
- Confirm whether MFA/password reset are required before release.