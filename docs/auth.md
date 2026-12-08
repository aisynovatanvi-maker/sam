# Authentication and Authorization (SAM)

## Architecture
- Server-managed sessions stored in the `sessions` table.
- Only SHA-256 hashes of session tokens are stored.
- Session token is delivered as an `HttpOnly` cookie named `sam_session`.
- CSRF protection uses a double-submit token for state-changing requests.
- RBAC is enforced on the backend using `roles`, `permissions`, `role_permissions`, and `user_roles`.

## Endpoints
- `GET /api/auth/csrf-token` — issue a CSRF token.
- `POST /api/auth/login` — authenticate and create a session.
- `POST /api/auth/logout` — revoke the active session (CSRF-protected).
- `GET /api/auth/me` — return the authenticated user, roles, and permissions.

## Environment
- `NODE_ENV`, `HOST`, `PORT`, `APP_URL`, `API_URL`
- `JWT_SECRET` is used as the CSRF secret until a dedicated secret is added.
- `DB_*` settings for the independent SAM database.

## Local versus production
- Local development uses HTTP and `Secure=false`.
- Production must use HTTPS and `Secure=true`.
- Do not weaken production cookie security for local development.

## Provisioning the first administrator
Set `SAM_ADMIN_EMAIL` and `SAM_ADMIN_PASSWORD`, then start the API or run:
```bash
npm run provision:admin -w apps/api
```
The API also ensures the configured permanent administrator account exists and is active on startup. The administrator role is enforced and failed-login lockout is disabled for that account. Password recovery remains available through the existing secure recovery workflow; set `SAM_ADMIN_RESET_PASSWORD=true` with `SAM_ADMIN_PASSWORD` for a controlled bootstrap password reset.

## Testing
- Unit tests: password hashing.
- Integration tests: login, logout, CSRF, session validation, and current-user lookup against the live SAM database.
- Run `npm run test`.

## Known limitations
- Rate limiting uses in-memory storage; production should use a shared store.
- No MFA, password reset workflow, or user management UI is implemented yet.
- Role/permission administration endpoints are not implemented yet.