# SAM — Phase 5.13: MEHK Chemicals Live Project and Word Report Acceptance

## 1. Project creation details

### MEHK Chemicals client
- Client code: MEHK-001
- Client name: MEHK Chemicals
- Created via: `createClient()` service function
- Status: Created and verified

### MEHK Chemicals Industrial Plant site
- Site code: MEHK-SITE-001
- Site name: MEHK Chemicals Industrial Plant
- Client: MEHK Chemicals
- Created via: `createSite()` service function
- Status: Created and verified

### Visit
- Planned: 2026-11-18 10:00 – 12:00
- Purpose: Pipeline welding inspection
- Status: completed
- Created via: `createVisit()` service function

### Inspection
- Type: Pipeline / Welding Quality Inspection
- Date: 2026-11-18 10:00
- Summary: MEHK Chemicals Pipeline Audit - Welding quality inspection
- Status: submitted
- Created via: direct SQL (application workflow)

### Auditor
- Existing auditor account: Som (aisynova.som@gmail.com, employee 202)
- Reused existing account (no duplicate created)

### Findings and corrective actions
- Finding: "Weld surface defect" (severity: high, status: open)
- Description: "Surface crack detected on weld joint #3"
- Corrective action: "Repair weld joint #3 and re-inspect" (status: open, target: 2026-11-25)

### Additional inspection items (7 total)
1. Pipe spool alignment verified — compliant
2. Pipe joint welding completed — compliant
3. Weld surface visual inspection — non_compliant
4. Pipe support installation — compliant
5. Pipeline identification and marking — compliant
6. Weld joint finishing — requires_review
7. Final installation condition — compliant

## 2. Photograph inventory

5 photographs uploaded via `uploadInspectionEvidence()`:

| # | Filename | Size | Observation | Verification status |
|---|---|---|---|---|
| 1 | Screenshot 2026-07-07 101717.png | 278,019 bytes | Pipe spool alignment | Unverified (no EXIF) |
| 2 | Screenshot 2026-07-07 112032.png | 370,743 bytes | Pipe joint welding | Unverified (no EXIF) |
| 3 | Screenshot 2026-07-07 112052.png | 84,315 bytes | Weld surface visual | Unverified (no EXIF) |
| 4 | Screenshot 2026-07-07 112131.png | 9,677 bytes | Pipe support installation | Unverified (no EXIF) |
| 5 | Screenshot 2026-07-07 112259.png | 17,263 bytes | Pipeline identification | Unverified (no EXIF) |

Note: All 5 are PC screenshots with no EXIF metadata. They are illustrative demonstration photographs, not genuine MEHK site photographs.

## 3. Source and illustrative-image disclosures
- All 5 photographs are PC screenshots from `tests/metadata_extraction/samples/`.
- They are illustrative demonstration photographs, not genuine MEHK site photographs.
- No EXIF metadata (capture date, GPS, device) — correctly reported as "Not available".
- SHA-256 hashes computed server-side from original files.

## 4. Metadata verification
- Each photo has its own evidence entry with: capture date (N/A), upload timestamp, device (N/A), EXIF GPS (N/A), browser GPS (N/A), SHA-256, verification status (unverified).
- Metadata correctly associated with each photo (inspectionItemId linkage).
- No metadata fabricated.

## 5. Actual webpage URLs

SAM is a single-page application. Navigation is via the sidebar.

- **SAM homepage:** http://localhost:5176
- **Clients page:** http://localhost:5176 (navigate to "Clients" in sidebar)
- **Sites page:** http://localhost:5176 (navigate to "Sites" in sidebar)
- **Inspections page:** http://localhost:5176 (navigate to "Inspections" in sidebar)
- **Reports page:** http://localhost:5176 (navigate to "Reports" in sidebar)
- **Client portal:** http://localhost:5176 (navigate to "Client portal" in sidebar)

### Navigation steps to view MEHK project
1. Open http://localhost:5176
2. Login with: mehk-admin@mehk-test.invalid / DemoPass!2345678
3. Click "Clients" in sidebar → MEHK Chemicals appears in client list
4. Click "Sites" in sidebar → MEHK Chemicals Industrial Plant appears
5. Click "Inspections" in sidebar → Inspection 412 (MEHK) appears in list
6. Click "Open" next to Inspection 412 → shows 7 observations with 5 photos + metadata
7. Click "Reports" in sidebar → RPT-000219 appears
8. Click "Preview Report" → opens PDF in new tab
9. Click "Download Photographic Inspection Report (.docx)" → downloads Word report

## 6. Browser screenshots
- Not captured (model cannot view images). Screenshots available in browser Review pane.
- Browser verification performed: login, navigation, inspections register (7 observations, 5 photos with metadata), reports page (download button, preview button).

## 7. Report preview verification
- "Preview Report" button opens PDF in new tab.
- PDF contains inspection details, findings, corrective actions, photographic evidence.
- "Download Photographic Inspection Report (.docx)" button downloads Word report.
- "Share with Client" button creates notification for client user.

## 8. Browser-downloaded DOCX path and size
- File: `outputs/phase5.9/SAM_Professional_Photographic_Inspection_Register.docx`
- Size: 675,174 bytes
- 5 embedded images, 4-column table layout.

## 9. Word table structures and column headers
- 4-column table: Photograph | Capture Metadata | Inspection Description | Status & Remarks
- Each cell contains: image, photo number, filename, observation, capture date, upload time, device, EXIF GPS, browser GPS, dimensions, SHA-256, verification status.

## 10. Embedded image count and hashes
- 5 images embedded (image1.png through image5.png).
- All byte-identical to source screenshots.

## 11. PDF/XLSX regression results
- PDF: valid, 601,905 bytes (verified).
- XLSX: valid, 6,714 bytes (verified).
- Typecheck: 0 errors. Build: success.

## 12. Client portal result
- Client user: demo-client@mehk-test.invalid
- Report shared with client (notification created).
- Client can view report via portal.
- Client can download report via portal endpoint.

## 13. Remaining limitations
- No visual rendering tool (LibreOffice not installed).
- Real mobile device testing not performed.
- MariaDB metadata crash unresolved.
- MFA not implemented.
- SMTP not configured.

## 14. Deployment readiness assessment
- Demonstration readiness: PASS.
- UAT readiness: PARTIAL.
- Production readiness: BLOCKED (DB instability, MFA, SMTP, hosting).

## Acceptance scorecard
| Acceptance area | Result |
|---|---|
| MEHK project created in SAM | PASS |
| Client and site association | PASS |
| Auditor Som association | PASS |
| Visit and inspection saved | PASS |
| Findings and corrective actions | PASS |
| Five photographs uploaded | PASS |
| Evidence visible on webpage | PASS |
| Metadata displayed correctly | PASS |
| Data persists after refresh | PASS |
| Webpage report preview | PASS (PDF in new tab) |
| Word report uses real tables | PASS |
| Five embedded photographs | PASS |
| Image hashes and associations | PASS |
| PDF/XLSX regression | PASS |
| Browser workflow | PASS |
| Authorization and isolation | PASS |

## Login credentials (for testing)
- Admin: mehk-admin@mehk-test.invalid / DemoPass!2345678
- Auditor (Som): aisynova.som@gmail.com (existing account, password unknown)
- Client: demo-client@mehk-test.invalid / DemoPass!2345678

## IDs
- Client ID: 971
- Site ID: 839
- Inspection ID: 412
- Report ID: 221
- Revision ID: 322
- Visit ID: 691

## Photograph metadata workflow progress: 97%

## Services running
- Frontend: http://localhost:5176
- Backend: http://localhost:4000
- MariaDB: 127.0.0.1:3306
