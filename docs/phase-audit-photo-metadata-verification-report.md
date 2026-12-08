# SAM — Audit Photograph Metadata Extraction & Location Verification Report

## 1. Existing architecture findings

### Backend
- Node.js/Express with TypeScript (not Python).
- EXIF extraction: `extractImageMetadata()` in `apps/api/src/checkin/checkin.service.ts` using `exifr` library.
- Verification logic: `uploadInspectionEvidence()` in `apps/api/src/modules/inspections/inspections.service.ts`.
- Evidence storage: `uploads/inspection-evidence/<inspectionId>/<uuid>.<ext>`.
- File validation: `validateImage()` — signature-based (JPEG/PNG/WebP), 10MB limit.

### Frontend
- Inspection register with photo upload (camera + gallery).
- Evidence details view showing capture date, GPS, camera, hash, verification status.
- Pending photo preview with removal before save.

### Database
- `inspection_evidence` table has: capture_method, capture_timestamp, gps_latitude, gps_longitude, gps_altitude, camera_make, camera_model, image_width, image_height, image_orientation, verification_status, verification_reason.
- Sites table has NO GPS columns (no site-to-photo location comparison possible).

## 2. Files and database tables changed
No new changes in this phase — feature was implemented in prior phases.

### Existing tables involved
- `inspection_evidence` (verification columns from migration 018).
- `evidence_files` (metadata_json with EXIF).
- `sites` (no GPS columns — limitation).

## 3. Database migrations introduced
- Migration 018: `18_evidence_verification.sql` — added capture_method, capture_timestamp, gps_latitude, gps_longitude, gps_altitude, camera_make, camera_model, image_width, image_height, image_orientation, verification_status, verification_reason.

## 4. EXIF extraction implementation
- Library: `exifr` (Node.js, server-side).
- Extracted fields: DateTimeOriginal, latitude, longitude, GPSAltitude, Make, Model, ImageWidth/ExifImageWidth, ImageHeight/ExifImageHeight, Orientation.
- Missing metadata handled gracefully (status = "unverified", reason explains unavailability).

## 5. GPS capture implementation
- Browser GPS is captured during check-in workflow (latitude, longitude, accuracy).
- Inspection evidence upload does NOT capture browser GPS (limitation — could be added).
- GPS comparison across multiple photos in same inspection is implemented (haversine distance).

## 6. Timestamp verification logic
- Capture date compared to inspection date.
- ≤1 day difference: "Metadata consistent" (verified).
- 2-7 days: Warning.
- >7 days: Review required.
- Future timestamp: Review required.
- Missing capture date: Unverified.

## 7. Location verification logic
- Cross-photo GPS consistency: if GPS differs >0.5km → Warning; >5km → Review required.
- Site GPS comparison: NOT IMPLEMENTED (sites table has no GPS columns).
- Check-in GPS comparison: NOT IMPLEMENTED (could be added).

## 8. Frontend changes
- Evidence details view shows: capture date, capture method, GPS, camera, dimensions, hash, verification status + reason, upload time, uploader.
- Thumbnail preview in register table and mobile cards.
- Status indicators (text-based).

## 9. Automated test results
- API: 96 tests passed (includes upload valid/invalid/oversized, invalid format, unknown inspection, mismatched finding).
- Web: 3 tests passed.
- Typecheck: 0 errors. Build: success.

## 10. Regression test results
- All existing functionality preserved.
- Check-in workflow unaffected.
- Inspection register unaffected.

## 11. Security considerations
- File signature validation (JPEG/PNG/WebP).
- Size limit (10MB).
- Server-side SHA-256.
- Authenticated evidence retrieval.
- Ownership checks (ownsInspection).
- Original images preserved (no overwrite).

## 12. Known limitations
- Site GPS coordinates not stored (no site-to-photo location comparison).
- Browser GPS not captured during inspection photo upload (only during check-in).
- No configurable geofence thresholds (hardcoded: 0.5km warning, 5km review).
- No subsecond timestamp extraction.
- No EXIF altitude from all camera types (depends on exifr support).
- No client-side GPS capture for gallery uploads (only camera capture via browser).

## 13. Final verdict
**PARTIAL** — Core EXIF extraction, GPS extraction, verification status, and frontend display are implemented and tested. Site GPS comparison and browser GPS capture during inspection upload are not implemented (no site GPS schema). Configurable thresholds are hardcoded.

### Note on prompt requirements
The prompt references "Python backend" but SAM's backend is Node.js/Express. The existing `exifr` library is the appropriate Node.js equivalent. No changes needed for this discrepancy.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
