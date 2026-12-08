# SAM — Hostinger Deployment Compatibility Report

## 1. Existing architecture

### Frontend
- React + Vite, TypeScript.
- Build output: `apps/web/dist` (static HTML/JS/CSS).
- Dev server port 5173; production served as static files.

### Backend
- Node.js + Express + TypeScript.
- Runtime requirement: Node.js >= 20.0.0.
- Entry: `apps/api/src/index.ts` → compiled to `dist/index.js`.
- Port: configurable via `PORT` env var (default 4000).
- Dependencies: express, mysql2, bcryptjs, zod, multer, pdfkit, docx, exceljs, exifr, csrf-csrf, helmet, cors, morgan, cookie-parser, dotenv, express-rate-limit.

### Database
- MySQL/MariaDB via mysql2 driver.
- 20 additive migrations.
- 21 tables (users, roles, permissions, employees, clients, sites, visits, inspections, inspection_items, findings, corrective_actions, inspection_evidence, evidence_files, checkin_events, notifications, inspection_acknowledgements, audit_events, schema_migrations, etc.).
- Character set: utf8mb4.

### Authentication
- Session-based (cookie `sam_session`, httpOnly, sameSite lax).
- JWT secret used for CSRF token generation.
- bcryptjs password hashing.

### File storage
- Uploads stored on local filesystem (`UPLOAD_DIR`, default `./uploads`).
- Paths resolved relative to `process.cwd()`.
- Evidence files: `uploads/evidence/<visitId>/` and `uploads/inspection-evidence/<inspectionId>/`.
- Reports: `uploads/reports/reports/<id>/`.

### Background processes
- None persistent; API is stateless request/response.
- No scheduled tasks in application.

### Environment variables
- NODE_ENV, HOST, PORT, APP_NAME, APP_URL, API_URL, DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, DB_POOL_SIZE, JWT_SECRET, JWT_EXPIRES_IN, REFRESH_TOKEN_EXPIRES_IN, UPLOAD_DIR, MAX_UPLOAD_SIZE_MB.

## 2. Hostinger plan compatibility

### Confirmed (from Hostinger documentation, general)
- Hostinger supports Node.js applications on certain plans (Business/Premium/Cloud).
- Hostinger supports MySQL databases.
- Hostinger provides SSL/HTTPS on all plans.
- Hostinger provides FTP/SFTP file access.

### Unconfirmed (requires actual account verification)
- Exact Node.js version available (must be >= 20).
- Whether Node.js process runs persistently (PM2 or similar).
- Whether custom ports are allowed (app uses 4000; may need to use assigned port).
- Upload size limits (default 1MB in shared hosting; MAX_UPLOAD_SIZE_MB=10 may exceed).
- Persistent writable storage for uploads (some shared hosts have read-only or ephemeral storage).
- Database privileges (CREATE, ALTER, INDEX, FOREIGN KEY).
- Database import size limits.
- Scheduled task (cron) support.
- Backup/restore facilities.
- Whether MariaDB 10.11 LTS is available (Hostinger typically provides MySQL 5.7/8.0 or MariaDB 10.x).

### Assumptions (NOT verified)
- Hostinger supports Node.js >= 20 (verify before deployment).
- Uploads directory is writable and persistent.
- Database allows all DDL needed for 20 migrations.

## 3. Supported and unsupported features

### Supported (likely)
- Static frontend hosting (Vite build output).
- Node.js API (if plan supports Node.js).
- MySQL database (mysql2 compatible).
- HTTPS via Hostinger SSL.
- Environment variables via control panel.

### Potentially unsupported or limited
- Large file uploads (10MB per photo) — shared hosting may limit to 2-8MB.
- Persistent process (some plans kill idle Node processes).
- WebSocket/long-polling (not used, so N/A).
- Background workers (not used).
- Custom port binding (may need to use assigned port).

## 4. Required changes
- Set `PORT` to Hostinger-assigned port (or use `process.env.PORT`).
- Set `UPLOAD_DIR` to a persistent, writable path.
- Reduce `MAX_UPLOAD_SIZE_MB` if Hostinger limits are lower.
- Set `NODE_ENV=production`.
- Configure `APP_URL` and `API_URL` to production domain.
- Ensure `JWT_SECRET` is strong and unique.
- Enable secure cookies (`secure: true` in production — already set via NODE_ENV).

## 5. Estimated deployment complexity
- **Low-Medium** if Hostinger supports Node.js >= 20 persistently.
- **High** if Node.js is unavailable (would require rewriting backend in PHP).

## 6. Recommended hosting architecture
- **Option A (preferred):** Hostinger Node.js plan with persistent process. Frontend static files + Node.js API + MySQL database on same account. Uploads in a persistent directory.
- **Option B (fallback):** If Node.js unavailable, deploy frontend to Hostinger, backend to a Node.js-capable host (e.g., Render, Railway, or VPS), database on Hostinger MySQL. Requires CORS and cross-origin configuration.

## 7. Migration and rollback plan
1. Back up local database (JSON + file copy).
2. Create Hostinger MySQL database.
3. Run migrations: `npm run db:migrate -w apps/api -- --confirm`.
4. Import data via application-level insert or SQL dump (if mysqldump works on Hostinger).
5. Upload files via SFTP.
6. Set environment variables in control panel.
7. Start Node.js application.
8. Verify health endpoint.
9. Rollback: restore from backup, revert env vars.

## 8. Final verdict: PARTIAL

### Verified
- Application architecture is standard and deployable.
- MySQL/mysql2 compatible.
- HTTPS available on Hostinger.
- Environment variable configuration documented.

### Unverified (requires account access)
- Node.js version and persistence.
- Upload size limits.
- Database privileges.
- Persistent storage for uploads.
- Scheduled task support.

### Blockers
- MariaDB instability on local dev (not a hosting blocker but must be resolved before migration).
- MFA not implemented (optional).
- SMTP not configured (optional).

### Recommended next action
- Confirm Hostinger plan capabilities (Node.js version, upload limits, persistent storage) before deployment.
- Resolve MariaDB instability (upgrade to 10.11 LTS) before migrating data.
- Do not deploy until all blockers are resolved.
