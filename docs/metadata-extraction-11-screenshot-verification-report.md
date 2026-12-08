# SAM — Real Image Metadata Extraction Test Report (11 Screenshots)

## 1. Total files discovered
11 image files in `tests/metadata_extraction/samples/`. All PNG format.

## 2. Total files processed
11. All processed successfully (extractionStatus: "success").

## 3. Successful extractions
11 of 11. No extraction errors.

## 4. Genuine extraction failures
0. No errors. All files were readable and processed.

## 5. Expected missing EXIF fields
All 11 are PC screenshots. None contain EXIF metadata (no camera, no GPS, no capture timestamp). This is expected and correctly reported as "success" with missing fields listed, not as an error.

Missing fields for all 11: capture date/time, GPS latitude, GPS longitude, camera manufacturer, camera model, orientation.

## 6. SHA-256 verification results
All 11 hashes independently verified via `Get-FileHash -Algorithm SHA256`. All match the runner output.

Sample verification:
- `Screenshot 2026-07-07 101717.png`: a69775146021d703e4164e36e7381a75cc495547300eff4e996ad71321caaaad ✓
- `Screenshot 2026-07-07 112032.png`: 62f6e8c6fb006419f1d643490b42da6d8bd7a25a516a5fe12bd6fbda5440eb7a ✓
- `Screenshot 2026-07-07 112052.png`: 1ecd66caf6961cf6839965d722996760ba71e5995512d0972faaf5f05efebf53 ✓

## 7. JSON/CSV/Markdown consistency
- JSON: 11 image entries. ✓
- CSV: 11 data rows (+1 header). ✓
- Markdown: 12 `##` sections (1 summary + 11 per-image). ✓
- All three formats contain matching file names, dimensions, hashes, and statuses.

## 8. Database safety confirmation
- No database writes occurred. The runner only calls `extractImageMetadata()` (pure function, no DB access).
- DB record counts unchanged: inspections=2 (131, 209), evidence=0, ie=0, visits=4.

## 9. Complete per-image results

| # | File | Dimensions | Size | EXIF | Capture Time | Device | GPS | Hash (first 12) | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Screenshot 2026-07-07 101717.png | 1374×776 | 278,019 | No | N/A | N/A | N/A | a69775146021 | success |
| 2 | Screenshot 2026-07-07 112032.png | 1920×1032 | 370,743 | No | N/A | N/A | N/A | 62f6e8c6fb00 | success |
| 3 | Screenshot 2026-07-07 112052.png | 429×434 | 84,315 | No | N/A | N/A | N/A | 1ecd66caf696 | success |
| 4 | Screenshot 2026-07-07 112131.png | 185×159 | 9,677 | No | N/A | N/A | N/A | 62871da0a18f | success |
| 5 | Screenshot 2026-07-07 112259.png | 235×217 | 17,263 | No | N/A | N/A | N/A | d25a33a25ac8 | success |
| 6 | Screenshot 2026-07-07 112327.png | 127×126 | 8,158 | No | N/A | N/A | N/A | 6c4e5312aa3c | success |
| 7 | Screenshot 2026-07-07 112403.png | 232×200 | 50,163 | No | N/A | N/A | N/A | 490fe2690ef0 | success |
| 8 | Screenshot 2026-07-08 104830.png | 350×643 | 55,392 | No | N/A | N/A | N/A | 8a16144ec23a | success |
| 9 | Screenshot 2026-07-08 104945.png | 1431×286 | 82,492 | No | N/A | N/A | N/A | 8411245fcab1 | success |
| 10 | Screenshot 2026-07-09 105958.png | 144×327 | 41,585 | No | N/A | N/A | N/A | 1f19bff1ee09 | success |
| 11 | Screenshot 2026-07-09 110032.png | 155×276 | 39,210 | No | N/A | N/A | N/A | c2dd1c474a0b | success |

## 10. Screenshots/command output as evidence
- Runner output: "Found 11 supported image(s)."
- All 11 processed with status "success".
- All 11 hash matches: true.
- No extraction errors.

## Verdicts

| Area | Verdict |
|---|---|
| Extraction engine | PASS — all 11 files processed, no errors, dimensions correctly extracted |
| Screenshot metadata handling | PASS — missing EXIF correctly reported as missing fields, not errors |
| SHA-256 verification | PASS — all 11 hashes independently verified |
| Report generation | PASS — JSON (11 entries), CSV (11 rows), Markdown (11 sections) |
| Database safety | PASS — no DB writes, record counts unchanged |

## Photograph metadata progress: 85% (unchanged)
- These screenshots demonstrate that the extraction engine works correctly on real files.
- They verify EXIF unavailability handling, dimension extraction, and SHA-256 integrity.
- They do NOT verify: camera capture GPS, EXIF timestamp extraction, device info (screenshots have no EXIF).
- Camera photograph testing still required for full acceptance.

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
