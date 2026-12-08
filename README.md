# Site Audit Management System (SAM)

Independent application. Not connected to the reference HRMS.

## Stack
- Frontend: React + TypeScript + Vite
- Backend: Node.js + TypeScript (Express)
- Shared: TypeScript package
- Database target: MySQL (SAM-owned; not provisioned in this phase)

## Requirements
- Node.js >= 20 (LTS recommended for production; local dev may use newer)
- npm >= 10

## Install
```bash
npm install
```

## Development
Run API and web in separate terminals:
```bash
npm run dev -w apps/api
npm run dev -w apps/web
```
Or both (requires concurrently):
```bash
npm run dev
```

- Web: http://localhost:5173
- API: http://localhost:4000
- Health: http://localhost:4000/api/health

## Build
```bash
npm run build
```

## Type check
```bash
npm run typecheck
```

## Tests
```bash
npm run test
```

## Environment
Copy `.env.example` to `.env` and fill values. Never commit `.env`.

`HOST` defaults to `127.0.0.1` for local development. Hosting-specific bind addresses must be verified before deployment.

## Database
See `docs/database.md`. Create a dedicated SAM database manually; never reuse the HRMS database.

## Authentication
See `docs/auth.md`. The API uses server-managed, hashed session tokens in an `HttpOnly` cookie. RBAC is enforced on the backend.

## Notes
- Business modules, authentication, and database migrations are not implemented yet.
- This repository is independent of the reference HRMS.
