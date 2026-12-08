# SAM Architecture (Foundation)

## Repository layout
- `apps/web`: React + TypeScript + Vite frontend (responsive, mobile-first).
- `apps/api`: Node.js + TypeScript API (Express).
- `packages/shared`: shared types and validation schemas.
- `database/migrations`: reviewed SQL migrations (later phases).
- `database/seeds`: development seed data (later phases).

## Independence
SAM owns its own authentication, users, roles, data, and database. It does not reuse the reference HRMS.

## Status
Phase 2A database foundation implemented: identity schema, migrations, seed strategy, and tests. Authentication endpoints and RBAC middleware are not implemented yet.

## Database
- Independent MySQL/MariaDB database.
- `mysql2` connection pool.
- Versioned SQL migrations in `database/migrations/`.
- Migration history table: `schema_migrations`.

## Authentication
- Server-managed sessions with hashed tokens in `HttpOnly` cookies.
- CSRF protection for state-changing requests.
- Backend-enforced RBAC using seeded roles and permissions.
- Audit events for login, logout, and security actions.
