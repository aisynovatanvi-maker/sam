# SAM — Phase 5.3: Inspection Report Integration Assessment

## 1. Existing report architecture

### Backend
- `apps/api/src/modules/reports/reports.service.ts` — `buildReportData()` fetches inspection, visit, site, client, auditor, findings, corrective actions, evidence count.
- `generateDocx()` and `generatePdf()` create files using `docx` and `pdfkit`.
- Files stored at `uploads/reports/reports/<id>/rev-<n>.docx/.pdf`.
- Download via `GET /api/reports/revisions/:id/download/:type`.

### Report data included
- Client info, site info, visit, inspection, auditor.
- Findings (title, description, severity, status, category).
- Corrective actions (action text, status, target date, owner).
- Evidence count (number only, no photos or metadata).

### Report data NOT included
- Inspection items (observations) — not fetched.
- Photographs — not included.
- Evidence metadata (capture date, GPS, device, hash, verification status) — not included.
- Acknowledgements — not included.

### Frontend
- Reports page: list reports, generate from submitted inspection, submit/approve/issue, download Word/PDF.

## 2. Prototype comparison

| Feature | Prototype | Existing reports |
|---|---|---|
| One photo per row | Yes | No photos included |
| Metadata below photo | Yes | N/A |
| Image aspect ratio | Preserved | N/A |
| SHA-256 display | Yes (truncated) | No |
| Missing EXIF handling | "Not available" | N/A |
| Long filename handling | Word-break | N/A |
| Page breaks | page-break-inside: avoid | N/A |
| A4 PDF readability | Yes | Basic |

### Key differences
1. Reports currently have NO photograph section.
2. Reports currently have NO evidence metadata.
3. Reports include findings and corrective actions but not inspection items (observations).
4. The prototype is a standalone HTML file; integration requires modifying report generation.

## 3. Data retrieval verification
- `buildReportData()` already fetches inspection, visit, site, client, auditor, findings, corrective actions.
- Evidence count is fetched but not individual evidence entries.
- `listEvidenceRegister()` exists and returns full metadata (capture date, GPS, device, hash, verification status, uploader).
- `listInspectionItems()` exists and returns observations (description, result, notes).
- Both are available in `inspections.service.ts` and can be called from `buildReportData()`.

## 4. Security and permission assessment
- Report download requires `reports.download` permission.
- Inspection evidence retrieval requires `ownsInspection()` check.
- Report generation requires `reports.create` and submitted inspection.
- Client access: reports are filtered by `reports.read` / `reports.read_own`.
- Evidence metadata should be included only for authorised users (already enforced by `ownsInspection`).

## 5. PDF and mobile design assessment
- PDF generation uses `pdfkit` (programmatic, not HTML-to-PDF).
- Adding photo+metadata table to PDF requires embedding images via `doc.image()` and drawing text.
- A4 portrait: images should be scaled to fit column width.
- Page breaks: use `doc.addPage()` when content exceeds page height.
- Mobile: reports are downloaded as files, not viewed in-app (existing pattern).

## 6. Proposed integration architecture
1. Modify `buildReportData()` to also fetch inspection items and evidence register entries.
2. Group evidence by `inspectionItemId` for per-observation photo association.
3. In `generateDocx()` and `generatePdf()`, add a "Photographic Evidence" section:
   - For each inspection item with evidence, render photo + metadata table.
   - Include all fields from the prototype.
4. Add an XLSX report endpoint (already implemented as `/:id/export/xlsx`).
5. Frontend: add "Download Report" button on reports page (already exists).

### Files to modify
- `apps/api/src/modules/reports/reports.service.ts` — `buildReportData()`, `generateDocx()`, `generatePdf()`.
- `apps/web/src/services/reports.ts` — add evidence register types (optional).
- `apps/web/src/App.tsx` — reports page already has download links.

## 7. Acceptance criteria for next implementation phase
1. Report includes all inspection observations.
2. Report includes each photograph with its metadata below.
3. Metadata matches the evidence register (capture date, GPS, device, hash, verification).
4. Missing metadata shows "Not available".
5. SHA-256 displayed (truncated or full).
6. Page breaks keep photo + metadata together.
7. Authorization enforced (only authorised users can download).
8. Existing PDF/Word functionality preserved.

## 8. Verdicts
- Existing report architecture: **PARTIAL** (findings + corrective actions; no photos/metadata).
- Metadata retrieval readiness: **PASS** (listEvidenceRegister and listInspectionItems available).
- Photograph association: **PASS** (inspectionItemId links photos to observations).
- PDF integration readiness: **PARTIAL** (pdfkit supports images; requires implementation).
- Mobile presentation readiness: **PASS** (reports are downloaded files).
- Security and permissions: **PASS** (existing authz enforced).

## Photograph metadata progress: 85% (unchanged)

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
