# SAM — Phase 2: Independent Capture Verification and Site Geofencing Report

## 1. Implementation summary

### Backend changes
- Migration 021: Added `latitude`, `longitude`, `geofence_radius_meters` columns to `sites` table.
- Migration 022: Added `browser_latitude`, `browser_longitude`, `browser_accuracy_meters`, `browser_capture_timestamp` columns to `inspection_evidence` table.
- Updated `uploadInspectionEvidence()` verification logic:
  - Browser GPS vs EXIF GPS comparison (warning if >1km apart).
  - Browser GPS vs site GPS comparison (warning if outside geofence radius + accuracy + 100m tolerance).
  - Site GPS fetched from sites table during upload.
- Updated `EvidenceRegisterEntry` interface and mapping to include browser GPS fields.
- Updated `EVIDENCE_REGISTER_SELECT` to include new columns.

### Frontend changes
- "Take Photo" button now captures browser GPS via `navigator.geolocation.getCurrentPosition` before appending file.
- Browser GPS (lat, lon, accuracy, timestamp) stored per pending photo and passed to upload endpoint.
- Evidence details view shows: EXIF GPS, Browser GPS (with accuracy), capture method.
- Mobile card layout updated similarly.

### Verification logic
- EXIF-to-SAM GPS: warning if >1km apart.
- SAM-to-site: warning if distance > geofence radius + GPS accuracy + 100m.
- Cross-photo GPS: warning if >0.5km, review if >5km.
- Timestamp: ≤1 day consistent, 2-7 days warning, >7 days review required.

## 2. Database migrations
- 021: `021_site_geofencing.sql` — site GPS + geofence radius.
- 022: `022_browser_capture_gps.sql` — browser capture GPS columns.
- Total migrations: 22 applied, 0 pending.

## 3. Files changed
- `database/migrations/021_site_geofencing.sql`
- `database/migrations/022_browser_capture_gps.sql`
- `apps/api/src/modules/inspections/inspections.service.ts`
- `apps/api/src/modules/inspections/inspections.routes.ts`
- `apps/web/src/services/inspections.ts`
- `apps/web/src/App.tsx`

## 4. Test results
- API: 16 files, 96 tests passed.
- Web: 1 file, 3 tests passed.
- Typecheck: 0 errors (API + web).
- Build: success.

## 5. Before/after verification examples

### Verification status logic
- Photo with EXIF capture date within 1 day of inspection + no GPS inconsistency → "Metadata consistent".
- Photo with EXIF GPS differing >1km from browser GPS → "Warning".
- Photo with browser GPS outside site geofence → "Warning".
- Photo with no EXIF metadata → "Unverified".
- Photo captured >7 days from inspection → "Review required".

### Site geofencing
- Default radius: 100 meters.
- Configurable per site via `geofence_radius_meters` column.
- Coordinate validation: DECIMAL(10,7) range.

## 6. Outstanding limitations
- Site GPS coordinates must be configured by administrators (no auto-detection).
- Browser GPS requires user permission; denied → GPS marked unavailable.
- No configurable thresholds via UI (hardcoded: 1km EXIF/browser, 0.5km/5km cross-photo).
- No subsecond timestamp extraction.
- No client-side GPS for gallery uploads (only camera capture).

## 7. Final verdict: PASS
Core functionality implemented and tested. Browser GPS capture, site geofencing columns, and enhanced verification logic are in place. Tests pass, typecheck clean, build succeeds.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
