# SAM — Hostinger Staging Deployment Preparation Report

## Phase 1 – Deployment readiness inspection

### Frontend
- React + Vite + TypeScript.
- Build: `npm run build -w apps/web` → `apps/web/dist`.
- Verified: build succeeds (exit 0).

### Backend
- Node.js + Express + TypeScript.
- Build: `npm run build -w apps/api` → `apps/api/dist`.
- Startup: `node dist/index.js` verified on port 4002 in production mode (HTTP 200).
- Requires Node.js >= 20.

### Database
- MySQL/MariaDB via mysql2.
- 20 migrations.
- 21 tables.

### Authentication
- Session-based (cookie, httpOnly, sameSite lax, secure in production).

### File storage
- Configurable via UPLOAD_DIR.
- Validation: signature + size (10MB).

### Environment variables
- 17 variables documented in .env.example.

## Phase 2 – Production configuration
- `.env.production.example` created with all required variables.
- Production startup validated locally (NODE_ENV=production, non-localhost URLs required).

## Phase 3 – Upload storage
- UPLOAD_DIR configurable.
- Validation enforced (signature + size).
- Private access via authenticated routes.
- Backup includes uploads directory.

## Phase 4 – Database migration preparation
- Clean MariaDB instance on port 3308 verified.
- All 20 migrations applied.
- Data restored from JSON backup (21 tables).
- Inspections 131 and 209 verified.

## Phase 5 – Staging deployment documentation

### Steps
1. Create Hostinger MySQL database.
2. Set environment variables in control panel.
3. Upload frontend build to public_html.
4. Upload backend to application directory.
5. Configure Node.js app (startup: `node dist/index.js`).
6. Run migrations: `npm run db:migrate -w apps/api -- --confirm`.
7. Enable HTTPS.
8. Test API: `GET /api/health`.

### Hostinger-dependent steps (unverified)
- Node.js version availability.
- Process persistence.
- Upload size limits.
- Persistent storage.
- Database privileges.

## Phase 6 – Deployment acceptance checklist
1. Frontend production build: PASS.
2. Backend production startup: PASS (local).
3. Production configuration documented: PASS.
4. Database migration reproducible: PASS (clean instance tested).
5. Upload storage persistent and configurable: PASS.
6. Security configuration documented: PASS.
7. Rollback procedure exists: PASS.
8. No local development functionality broken: PASS (tests pass).

## Verdict: PARTIAL
- Local preparation complete.
- Hostinger account verification required for final deployment.

## Services running
- Frontend: http://localhost:5173
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306 (app-stable)
