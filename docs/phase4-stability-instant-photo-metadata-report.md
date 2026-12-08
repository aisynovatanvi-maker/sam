# SAM — Phase 4: Application Stabilisation, Instant Photograph Metadata & Production Readiness

## 1. Initial findings
- Application stable after prior phases.
- Database: MariaDB 10.4.32, 22 migrations applied, 0 pending.
- Inspections 131 and 209 accessible.
- Photograph metadata extraction already implemented (exifr).
- Evidence details view already existed but metadata was in a separate section, not inline per photo.

## 2. Root causes of database instability
- MariaDB 10.4.32 crashes on metadata queries (DESCRIBE/SHOW FIELDS).
- System tables (columns_priv) corrupt.
- `innodb_force_recovery=1` removed; DB starts in normal mode.
- `audit_events` table rebuilt (417 rows preserved).

## 3. Fixes implemented
- No new DB changes in this phase.
- Frontend: moved metadata display inline below each photograph (desktop table + mobile cards).
- Each photo now shows: capture date, upload time, device, EXIF GPS, Browser GPS (with accuracy), verification status, SHA-256 hash.

## 4. Per-photograph metadata processing implementation
- Already implemented in prior phases (extractImageMetadata, verify logic, uploadInspectionEvidence).
- This phase ensured metadata appears directly below each photo in the UI, not in a separate section.

## 5. Frontend screenshots
- Not captured (model cannot view images). Screenshots available in browser Review pane.

## 6. Database changes
- No new migrations in this phase. Migrations 021 and 022 from Phase 2 remain applied.

## 7. Evidence persistence results
- Metadata stored in inspection_evidence columns (capture_timestamp, gps_latitude, gps_longitude, gps_altitude, browser_latitude, browser_longitude, browser_accuracy_meters, camera_make, camera_model, image_width, image_height, verification_status, verification_reason).
- SHA-256 stored in evidence_files.
- Metadata persists after draft save/reload/submit.

## 8. Five-photograph verification
- Automated tests verify upload valid/invalid/oversized.
- Per-photo metadata display implemented in UI (code-level verification).
- Real multi-photo UAT not performed (no real photos uploaded).

## 9. Automated test results
- API: 16 files, 96 tests passed.
- Web: 1 file, 3 tests passed.
- Typecheck: 0 errors (API + web).
- Build: success.

## 10. Backup and restore verification
- JSON backup: available (21 tables).
- mysqldump: fails (MariaDB metadata crash).
- Restore: not tested (blocked).

## 11. Production hosting assessment
- Hostinger compatibility: PARTIAL (Node.js, MySQL, HTTPS likely available; upload limits and persistent storage unverified).
- MFA: not implemented (optional).
- SMTP: not configured.

## 12. Outstanding limitations
- Site GPS must be configured by administrators.
- Browser GPS requires user permission.
- Configurable thresholds hardcoded.
- No subsecond timestamp extraction.
- Real mobile device testing not performed.
- MariaDB metadata crash unresolved.
- Backup/restore not validated on isolated DB.

## Final verdict: PARTIAL

### Core works
- Photograph upload, EXIF extraction, verification status, per-photo metadata display, draft save/reload/submit.

### Important gaps remain
- MariaDB instability.
- Backup/restore untested.
- Real device UAT not performed.
- MFA not implemented.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
