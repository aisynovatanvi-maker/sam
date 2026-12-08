# Database (SAM)

## Driver and migrations
- Driver: `mysql2` (connection pool).
- Migrations: versioned SQL files in `database/migrations/`, applied by `apps/api` CLI.
- Migration history table: `schema_migrations`.

## Environment variables
Set in `.env`:
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_POOL_SIZE` (optional).

## Create a dedicated SAM development database manually
Do not reuse the HRMS database. Example (run in your own MySQL client):
```sql
CREATE DATABASE sam_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'sam_dev'@'localhost' IDENTIFIED BY 'change-me';
GRANT ALL PRIVILEGES ON sam_dev.* TO 'sam_dev'@'localhost';
FLUSH PRIVILEGES;
```

## Migration commands
From `apps/api`:
```bash
npm run db:status
npm run db:migrate -- --confirm
npm run db:seed
```
- `db:status` shows applied and pending migrations.
- `db:migrate` requires `--confirm` or `SAM_DB_CONFIRMED=true`.
- No command creates or drops a database.

## Tests
```bash
npm run test
npm run lint
npm run typecheck
npm run build
```

## Identity table relationships
- `users` owns credentials and account status.
- `roles` and `permissions` define authorization.
- `role_permissions` maps permissions to roles.
- `user_roles` maps users to roles.
- `sessions` stores hashed session tokens and supports revocation.
- `password_reset_tokens` stores hashed reset tokens and prevents reuse.
- `audit_events` records security-relevant actions without raw secrets.

## Token storage principles
- Store only hashes of session and password-reset tokens.
- Never store raw bearer or reset tokens.
- Enforce expiry and consumption status.

## Migration recovery
- MySQL DDL may implicitly commit; failed migrations are reported with the migration name.
- Restore from backup before retrying if partial DDL occurred.
- No destructive reset command is provided.
