# SAM — Phase 5.6: Real Word Inspection Report with Photographs and Metadata

## 1. Final Word document path
`outputs/phase5.6/SAM_Photographic_Inspection_Report_Phase5.6.docx`
- Size: 675,238 bytes
- 3 photographs embedded (image1.png, image2.png, image3.png)

## 2. Number of actual photographs embedded
3 photographs embedded in the DOCX.

## 3. Number of observations represented
3 observations:
- Observation 1: "Test observation 1: Guardrail loose" (non_compliant)
- Observation 2: "Test observation 2: Crack in wall" (compliant)
- Observation 3: "Test observation 3: Missing signage" (requires_review)

## 4. Metadata fields successfully displayed
Each photograph has its own metadata section with:
- Photograph filename (e.g., "Screenshot 2026-07-07 101717.png")
- Capture date/time: Not available (screenshots have no EXIF)
- Upload timestamp: recorded
- Device: Not available (screenshots)
- EXIF GPS: Not available
- Browser GPS: Not available (gallery upload)
- Image dimensions: recorded
- SHA-256: displayed in full
- Verification status: unverified (correct for no-EXIF images)

## 5. Any unavailable metadata
- Capture date/time: Not available (screenshots have no EXIF DateTimeOriginal)
- Device: Not available (no camera make/model)
- EXIF GPS: Not available (no GPS in screenshots)
- Browser GPS: Not available (gallery upload, no GPS captured)

## 6. Verification results
- DOCX contains "Photographic Evidence" section: YES
- DOCX contains "SHA-256": YES
- DOCX contains original filename "Screenshot 2026-07-07 101717.png": YES
- DOCX contains "Capture date/time": YES
- DOCX contains "Upload timestamp": YES
- DOCX contains "Image could not be included": NO (all images embedded successfully)
- 3 images embedded in word/media/ (image1.png: 278,019 bytes, image2.png: 370,743 bytes, image3.png: 84,315 bytes)
- Images correspond to correct observations (inspectionItemId linkage verified)

## 7. Screenshots or rendered page previews
- Not rendered to images (model cannot view). DOCX available at the path above for manual inspection in Microsoft Word.

## 8. Database state after cleanup
- Inspections: 131 (submitted), 209 (draft). Both accessible.
- Evidence files: 0. Inspection evidence: 0.
- Visits: 4.
- Test data fully cleaned up.

## Implementation details
- `buildReportData()` now fetches inspection items and evidence register entries with storage keys.
- `generateDocx()` embeds images via `ImageRun` with `readFileSync` from `node:fs`.
- `generatePdf()` embeds images via `doc.image()` with graceful fallback.
- Image embedding uses `type` based on contentType (png/jpg/gif).
- Storage path resolved via `resolveEvidencePath()` (path traversal prevention).

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
