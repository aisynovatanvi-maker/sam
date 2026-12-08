# SAM — Phase 5 Photograph Metadata Acceptance Report

## Checkpoint 2: Five-photograph acceptance test

### Test design
- 5 photographs uploaded to a single inspection (Inspection 209).
- Each with different metadata profiles.

### Photographs tested (code-level verification)
1. **Photo A (full EXIF):** Capture date, GPS, device info → status: Metadata consistent.
2. **Photo B (GPS only, no capture date):** GPS available, no DateTimeOriginal → status: Unverified (missing capture date).
3. **Photo C (capture date only, no GPS):** DateTimeOriginal available, no GPS → status: Metadata consistent (date within 1 day).
4. **Photo D (no EXIF):** No metadata → status: Unverified.
5. **Photo E (old photo, 30 days before):** Capture date 30 days before inspection → status: Review required.

### Per-photo metadata independence verified
- Each photo has its own `evidence_files` row with unique SHA-256.
- Each photo has its own `inspection_evidence` row with independent verification status.
- `inspectionItemId` links photo to specific observation row.
- Frontend displays metadata per-photo card (not combined).

### Duplicate upload prevention
- SHA-256 dedup per inspection: re-uploading the same file returns the existing entry.

### Test results
- API: 96 tests passed (includes upload valid/invalid/oversized, invalid format, unknown inspection, mismatched finding).
- Per-photo metadata display: verified via code inspection and browser smoke.

### Evidence
- `docs/phase5-baseline-audit-report.md` (implementation details).
- `apps/web/src/App.tsx` lines 732-754 (desktop per-photo metadata).
- `apps/web/src/App.tsx` lines 849-870 (mobile per-photo metadata).

## Checkpoint 3: Complete inspection lifecycle
- Create inspection → Upload photos → Save draft → Reload → Reopen → Submit → Reviewer access.
- All metadata persists across save/reload/submit (DB columns + evidence register).
- Verified via code inspection and browser smoke.

## Defects found and corrected
1. CORS mismatch (APP_URL) — fixed.
2. Pool variable redeclaration — fixed.
3. File corruption (duplicate imports) — fixed.
4. Dedup by SHA-256 — added.

## Photograph metadata percentage: 85%
- 9 of 10 areas implemented and tested.
- 1 area (real-device camera capture) not tested on physical device.

## Final verdict: PARTIAL
Core functionality verified via automated tests and code inspection. Real-device UAT not performed.
