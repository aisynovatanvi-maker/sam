# Phase 48 — Inspection Register, Defect Reinspection and Report Revision Design

**Mode:** Design and gap analysis only. No code, schema, migration, dependency, database, or configuration changes were made. The only artifact is this document.

**Repository:** `C:\xampp\htdocs\Site audit management`
**Out of scope:** `C:\xampp\htdocs\sce_hrms_core` (never accessed), uploaded evidence contents, `.env`, `browser-test-creds.txt`, the MariaDB data directory, and the Phase 45 preservation set.

**Verification basis:** Static source inspection of `database/migrations/001`–`015`, `apps/api/src/modules/{inspections,reports,portal,scheduling,employees}`, `apps/api/src/checkin`, `apps/api/src/middleware`, `apps/web/src/App.tsx`, existing tests, and the Phase 41–47 documentation. MariaDB is stopped; no runtime, database, migration, or browser verification was possible. Items marked **Cannot verify** below are not assumptions of failure — they are simply unproven.

---

## 1. Executive verdict

The current SAM implementation is a credible **first-generation inspection and reporting foundation**, but it cannot satisfy the required continuing-inspection workflow without structural change.

What exists and is genuinely useful:

- Permanent physical visit records (`site_visits`) with separate check-in/check-out events and hashed evidence files.
- An inspection parent record linked to a visit, site, and auditor, with basic draft/submitted/amended states.
- Findings and corrective actions with a small status model.
- An evidence register that can attach evidence to an inspection, finding, or corrective action, with descriptions, remarks, and a register status.
- Report revisions with immutable file snapshots, SHA-256 hashes, and a controlled draft → submitted → approved → issued lifecycle.
- A client portal that exposes only issued reports.

What is missing or structurally wrong for this workflow:

1. **The inspection identity is per-visit, not continuing.** `inspections` has a non-null `visit_id`, and a reinspection is created as a second `inspections` row via `reinspection_of_inspection_id`. There is no permanent inspection reference, no client ownership on the inspection row, no scope field, and no case-level status. Reinspection links are unvalidated and do not connect findings or evidence.
2. **There is no per-item version history.** `findings` is a single mutable row per defect. `inspection_items` is a single mutable checklist row. A reinspection cannot add a new evidence version with its own description, timestamp, decision, and prior-version link; it can only overwrite the existing description/status or create an unrelated new inspection.
3. **Evidence has no version chain and no inspection upload path.** `evidence_files.checkin_event_id` is `NOT NULL`; evidence can only be created by check-in or check-out, at most one photo per event. `POST /api/inspections/:id/evidence` only links an already-existing file. `inspection_evidence` has no `version_no`, no `prior_evidence_id`, no reviewer decision, and no per-item review object.
4. **The report is not one continuing report per inspection.** `reports` has no unique constraint on `inspection_id`; `createReport` can be called repeatedly for the same inspection. The report snapshot contains findings and a raw evidence count, not the register of items with photographs, descriptions, decisions, and reinspection history.
5. **Unchanged and changed items are not distinguished.** Every revision regenerates the same flat document from current rows. There is no revision-item map, no “carried forward from Rev X” semantics, and no way to prove what was included in an issued revision beyond `snapshot_json`.
6. **Starting a correction removes client access to the last issued report.** `createCorrection` sets `reports.status = 'draft'` and moves `current_revision_id` to the new draft; the portal only serves reports whose status is `issued`. The client therefore loses access to the previously issued revision while a correction is in progress.

**Verdict:** The current structure can support a **pilot of single-visit inspections**, but it **cannot support the required continuing inspection, repeated reinspection, evidence-version, and report-revision workflow without an architectural extension**. The recommended path is an **additive evolution** — retain the existing identity, visit, check-in, evidence-file, and report-file foundations; add case/visit separation, finding versions, evidence versions, review decisions, and a report-revision item map. A full rewrite is not justified.

---

## 2. Proposed end-to-end workflow

### 2.1 Roles

| Role | Responsibilities in this workflow |
|---|---|
| **Auditor / Inspector** | Execute visits, raise and describe findings, upload evidence, respond to rejection, submit for review |
| **Audit Manager / Reviewer** | Accept or reject individual findings, request reinspection, comment, approve and issue report revisions, close the case |
| **Site Coordinator** | Schedule the initial visit and reinspection visits, assign the auditor, maintain site/client data |
| **SAM Administrator** | Configuration, override, user management; should not routinely perform both inspection and review |
| **Client** | Read-only access to issued report revisions for its own client account; never sees draft evidence or internal review comments |

### 2.2 State machines

Five separate state machines must not be conflated.

**A. Inspection case status (`inspections.case_status`)**

| Status | Meaning | Who sets it |
|---|---|---|
| `draft` | Case opened; no visit executed | Auditor or coordinator |
| `in_progress` | At least one visit in progress or findings being prepared | Auditor/coordinator |
| `awaiting_review` | Inspector submitted one or more items and is waiting for reviewer decisions | Auditor (on submit) |
| `reinspection_required` | At least one item requires a physical revisit | Reviewer |
| `report_pending` | All required items are accepted/closed; report revision is being prepared/approved | Reviewer |
| `closed` | Final report revision issued and all required items accepted/closed | Reviewer/admin |
| `cancelled` | Case abandoned; retained for audit | Admin/coordinator |

**B. Inspection visit status (`inspection_visits.status`)**

`planned` → `in_progress` → `submitted` → `reviewed` → `closed`, with `cancelled` as a terminal branch. The visit status describes the visit, not the whole case.

**C. Finding status (`findings.current_status`)**

The six requested statuses are sufficient, with one clarification:

| Status | Meaning | Who sets it | Stage |
|---|---|---|---|
| `draft` | Inspector is still editing the current version | Auditor (owner) | Investigation |
| `submitted` | Current version submitted for review | Auditor (owner) | After submit |
| `accepted` | Reviewer accepted the current version | Reviewer | Review |
| `rejected` | Reviewer rejected the current version; corrective action required | Reviewer | Review |
| `reinspection_required` | Reviewer requires a physical revisit before a decision can be accepted | Reviewer | Review |
| `closed` | Item formally resolved and no further action required | Reviewer or admin | Closure |

`rejected` covers a documentary/evidence rejection that can be answered by a new evidence version. `reinspection_required` is the stronger decision that explicitly requires a new physical visit. Both can lead to a new finding version. `closed` is terminal for normal flow; reopening creates a new version and a `reopened` audit event rather than silently editing a closed row.

**D. Evidence review status (on a finding version)**

`pending` → `accepted` | `rejected` | `superseded`. A version is never edited after submission; a newer version supersedes it for “latest” display while remaining visible in history.

**E. Report revision status (`report_revisions.status`)**

`draft` → `submitted` → (`changes_requested` → `draft`/resubmit) → `approved` → `issued`. Add `superseded` only if a later revision replaces the current issued one; issued files remain downloadable regardless.

### 2.3 End-to-end flow (Requirement 5)

1. **Open the case.** Coordinator/auditor creates one continuing inspection case with a permanent reference, client, site, lead auditor, scope, and initial inspection date. No report exists yet.
2. **Schedule and execute the initial visit.** A normal `site_visits` record is created and linked as `inspection_visits` sequence 1. The auditor checks in, then raises findings and uploads initial evidence. Every visit keeps its own permanent visit, check-in/check-out, and evidence records.
3. **Submit findings.** The auditor submits each finding version, or submits the visit as a batch. The case moves to `awaiting_review`.
4. **Review individual items.** The reviewer accepts, rejects, or marks each finding `reinspection_required`, with comments. Decisions are independent per item.
5. **Raise corrective actions.** Rejected/reinspection items receive corrective actions with owner, due date, and status. The coordinator schedules a reinspection visit and assigns the auditor.
6. **Revisit the same item.** The auditor opens the existing finding — not a new finding — and creates version B with a new description, remarks, and new photographs. New evidence versions link to the prior version. Original evidence and hashes are preserved.
7. **Review again.** The reviewer compares version B against A, accepts or rejects, and records comments. Repeat as many cycles as needed; every cycle adds versions, never overwrites.
8. **Incorporate approved changes into the next report revision.** When the reviewer is ready, a new draft report revision is generated from the current accepted/closed state. Unchanged items carry forward their last accepted version; changed items incorporate the latest accepted version. The revision is submitted, approved, and issued.
9. **Close the case.** Closure is allowed only when every required finding is `accepted` or `closed`, every required corrective action is verified/closed or formally waived with a recorded reason, and the final report revision is issued.
10. **Post-issue change.** Any later change creates a new report revision. The previously issued PDF remains immutable and downloadable to authorized staff and the client.

### 2.4 Guard rules

- A finding cannot be submitted without at least one evidence version.
- A finding cannot be accepted while a required corrective action is open, unless an explicit waiver is recorded.
- A reinspection visit cannot be closed without a submitted finding version for every item it was scheduled to revisit.
- A case cannot be closed with any finding in `draft`, `submitted`, `rejected`, or `reinspection_required`.
- An issued report revision cannot be edited, deleted, or regenerated in place.
- A client can never create, update, or delete findings, evidence, decisions, or corrective actions.

---

## 3. Proposed inspector table layout

### 3.1 Page structure

The inspector page should be a **case workspace**, not a flat list.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ INS-2026-000123 · Client / Site · Case status: Reinspection required        │
│ Lead auditor: …   Scope: …   Initial date: …   Report: RPT-000123 Rev B     │
├─────────────────────────────────────────────────────────────────────────────┤
│ Visits: [1 · 2026-05-04 · completed] [2 · 2026-06-11 · scheduled] [+ Add]    │
├─────────────────────────────────────────────────────────────────────────────┤
│ Findings register                                       [Submit for review] │
│ ┌────┬──────────────┬──────────┬───────────┬────────┬─────────┬───────────┐ │
│ │ #  │ Location/Tag │ Category │ Latest    │ Photos │ Status  │ Actions   │ │
│ ├────┼──────────────┼──────────┼───────────┼────────┼─────────┼───────────┤ │
│ │001 │ Roof plant   │ Fire     │ Damaged   │ 3 (vC) │ Rejected│ Open      │ │
│ │002 │ Pump room    │ Electrical│ Exposed  │ 1 (vA) │ Accepted│ Open      │ │
│ │003 │ Lobby        │ Egress   │ Clear     │ 1 (vA) │ Closed  │ Open      │ │
│ └────┴──────────────┴──────────┴───────────┴────────┴─────────┴───────────┘ │
├─────────────────────────────────────────────────────────────────────────────┤
│ Finding 001 · Evidence history                        [Upload new version]  │
│ [vA thumbnail] 2026-05-04 10:12 · auditor@… · SHA-256 ab12… · Rejected      │
│ [vB thumbnail] 2026-06-11 09:40 · auditor@… · SHA-256 cd34… · Rejected      │
│ [vC thumbnail] 2026-07-02 11:05 · auditor@… · SHA-256 ef56… · Submitted     │
│ Latest by default; “Show all versions” toggle preserves history.            │
├─────────────────────────────────────────────────────────────────────────────┤
│ Description (current version)  [textarea]                                   │
│ Inspector remarks              [textarea]                                   │
│ Corrective action              [read-only summary / link]                   │
│ Reinspection required          [yes/no + reason]                            │
│ [Save draft] [Submit for review]                                            │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Table columns

| Column | Source | Notes |
|---|---|---|
| Item # | `findings.finding_number` | Stable for the life of the case; never renumbered |
| Location / equipment tag | `findings.location`, `findings.equipment_tag` | Required for a defect; free text or controlled list |
| Inspection point / category | `findings.category` | Correlates with the checklist item where applicable |
| Latest description | latest `finding_versions.inspector_description` | Truncated; full text in the detail panel |
| Photos | count + latest evidence version label | Thumbnail of latest version; history in the panel |
| Status | `findings.current_status` | Badge with the six states |
| Corrective action | latest action summary | “Open / due date”, “Verified”, “None required” |
| Reinspection | boolean + reason | Surfaces the reviewer’s requirement |
| Last updated | latest version/review timestamp | Server time only |
| Actions | Open / Upload / Submit / View history | Disabled or hidden by role and state |

### 3.3 Detail panel requirements

- Evidence timeline: version label (A, B, C…), thumbnail, server receive timestamp, uploader, SHA-256, EXIF summary, reviewer decision, reviewer comments.
- Upload control: multiple files per submission; each file becomes an evidence version in sequence; preview before upload; no destructive replacement.
- Description and remarks are **versioned**, not free-floating: editing after submission creates a new draft version, never an in-place change to a submitted version.
- Current status and the reason for the last decision are always visible.
- Reinspection history: every visit that touched the item, with date, auditor, version, decision, and comments.
- Submit-for-review is explicit and audited; a submitted version becomes read-only to the inspector.
- Read-only banners when the case is closed or the current report revision is issued.

### 3.4 Mobile/field behavior

- Camera-first upload with `accept="image/*"` and `capture="environment"`.
- Large touch targets; sticky item header; offline-safe “save draft” is desirable but out of scope for the first implementation.
- Server timestamps are authoritative; client timestamps are optional and clearly labelled.

---

## 4. Proposed reviewer workflow

### 4.1 Review queue

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Review queue                                                                 │
│ Filters: Client · Site · Auditor · Status · Age · Reinspection only          │
├──────────────────────────────────────────────────────────────────────────────┤
│ INS-2026-000123 · Site A · 4 items submitted · oldest 6 days · [Review]      │
│ INS-2026-000118 · Site B · 1 item reinspection required · [Review]           │
├──────────────────────────────────────────────────────────────────────────────┤
│ Pending reinspection                                                         │
│ Item 001 · Roof plant · required 2026-06-14 · visit 2 scheduled 2026-06-11  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Item review screen

- Header: case reference, client/site, auditor, visit/version, prior decision.
- **Evidence comparison**: current version on the left, immediately previous version on the right; click a version to pin it. Show:
  - image and thumbnail strip,
  - server receive timestamp and uploader,
  - SHA-256 (short form plus copyable full value),
  - EXIF make/model/capture time/GPS/dimensions,
  - description and remarks diff,
  - prior reviewer decision and comments.
- **Decision controls**: Accept / Reject / Reinspection required, with a required comment for reject or reinspection.
- **Corrective action panel**: action text, owner, due date, status, completion notes, verification. The reviewer can verify or reject completion; verification is audited.
- **Item history**: all versions and decisions in chronological order. Earlier versions remain viewable.
- **Bulk actions** only when every selected item is in the same state and the reviewer confirms; each item still records its own decision.

### 4.3 Report revision approval panel

```
Rev B (draft) — based on Rev A (issued 2026-05-20)
Changes in this revision:
  + Item 004 added (new finding)
  ~ Item 001 updated: evidence vC accepted
  ~ Item 002 updated: corrective action verified
  = Items 003, 005–012 unchanged (carried forward)
[Preview draft PDF] [Request changes] [Approve] [Issue]
```

- The reviewer must see a machine-generated diff before approving.
- Approval requires every included item to be accepted/closed and every required action verified.
- Issue freezes the PDF and Word files, records hashes, and makes the revision available to the portal.
- Separation of duties: the contributor of a finding version cannot be the sole approver of the report revision containing it, unless an explicit, audited override is configured. The same rule should apply to submit → approve → issue.

### 4.4 Reviewer guard rules

- Cannot accept an item with no evidence.
- Cannot accept an item whose required corrective action is open (unless a recorded waiver).
- Cannot issue a revision while any included item is `draft`, `submitted`, `rejected`, or `reinspection_required`.
- Cannot edit an issued revision; must create a correction revision.
- Every decision writes `audit_events` with actor, item, version, decision, and comment.

---

## 5. Proposed client portal presentation

The client portal is a **published-report viewer**, not an inspection workspace.

### 5.1 Report list

```
Issued reports
┌────────────────────┬──────────────┬──────────────┬──────────────┬───────────┐
│ Report             │ Site         │ Revision     │ Issued       │ Download  │
├────────────────────┼──────────────┼──────────────┼──────────────┼───────────┤
│ RPT-000123         │ Site A       │ Rev C        │ 2026-07-10   │ PDF Word  │
│ RPT-000118         │ Site B       │ Rev A        │ 2026-05-20   │ PDF Word  │
└────────────────────┴──────────────┴──────────────┴──────────────┴───────────┘
```

- Only reports belonging to the authenticated user’s `client_id` and only **issued** revisions are exposed.
- A “Revision history” control lists issued revisions with issue dates and a one-line reason (e.g., “Correction of item 001 evidence”). All issued revisions remain downloadable.
- Draft/submitted/approved revisions are never exposed.

### 5.2 Report detail

- Cover data: report number, revision label, inspection reference, client, site, issue date.
- Findings register: item number, location/tag, category, current status (`Accepted` / `Closed`), corrective-action summary, reinspection outcome.
- Photographs: latest **approved** evidence per item, with capture/upload date; no reviewer-only comments, no rejected evidence, no internal notes.
- Reinspection history: a concise, client-appropriate summary (visit date, item outcome), not internal drafts.
- Revision summary: what changed in this revision relative to the previous issued revision.
- Download PDF/Word for this revision; no editing controls anywhere.

### 5.3 Data exposure rules

- Client role gets `client_portal.read` only. It must not call inspection, finding, evidence, or report-internal endpoints.
- Server-side tenant checks are mandatory on every portal route (`report.client_id = user.client_id` and `revision.status = 'issued'`).
- PII minimisation: show only client-relevant evidence and findings; hide internal reviewer comments and staff-only notes.

### 5.4 Current UI gap

The existing portal UI (`apps/web/src/App.tsx:779-788`) lists sites and issued report numbers only. The API already supports a report detail and an issued-revision download (`portal.routes.ts:64-99`), but the UI does not expose them. The proposed portal is therefore mostly a frontend and reporting-data change, plus the `latest_issued_revision_id` fix described in §7.

---

## 6. Evidence versioning model

### 6.1 Core rule

**Evidence is append-only.** A new photograph creates a new evidence version. No prior file is overwritten, renamed, re-hashed, or deleted as part of normal operation.

### 6.2 Version labels

- Per finding: `vA`, `vB`, `vC`, … (equivalently `1`, `2`, `3` internally). The label is stable and displayed in the UI and PDF.
- Per finding version (cycle): one or more evidence versions may be submitted together (e.g., `vB1`, `vB2` if two photos are uploaded in cycle B). The cycle version and the photo version are related but distinct:
  - **Finding version** = the inspector’s description + remarks + review decision for one reinspection cycle.
  - **Evidence version** = an individual immutable photograph attached to that cycle.

This distinction prevents “one photo = one decision” ambiguity when multiple photographs support the same defect.

### 6.3 Storage and integrity

- `evidence_files` remains the low-level immutable blob record: `storage_key`, `content_type`, `size_bytes`, `sha256_hash`, `uploaded_by_user_id`, `server_received_at`, `metadata_json`.
- `storage_key` must be generated server-side and never reused: `evidence/<caseId>/<visitId>/<uuid>.<ext>` (current check-in path already uses a UUID: `checkin.service.ts:137`).
- The file is written once; the SHA-256 is computed from the exact bytes and stored. Downloads re-verify the hash before sending (already implemented for check-in evidence and report files).
- `inspection_evidence` should evolve into an `evidence_versions` table (or be extended) with:
  - `finding_id`, `finding_version_id`,
  - `evidence_version_no` (A/B/C sequence per finding),
  - `evidence_file_id` (unique),
  - `prior_evidence_version_id` (self-FK, nullable for the first),
  - `caption` / `description`,
  - `uploaded_by_user_id`, `server_received_at`,
  - `review_status` (`pending`, `accepted`, `rejected`, `superseded`),
  - `superseded_by_evidence_version_id` (nullable),
  - `created_at`.

### 6.4 Visibility rules

- **Default:** latest evidence version per finding (highest `evidence_version_no`).
- **History toggle:** authorized staff and reviewers can view all versions and all decisions.
- **Client:** only the latest approved version included in an issued report revision.
- Earlier versions are never hidden from authorized staff, and are never deleted by a newer upload.

### 6.5 Rejection and reinspection

When an item is rejected:

1. The existing finding is opened; no new finding is created for the same item.
2. A new finding version (B) is created with a new description and remarks.
3. New photographs are uploaded as evidence versions under that version.
4. The new version links to the prior finding version and evidence versions.
5. The prior version and photographs remain visible with the rejection decision.
6. The item status returns to `submitted` when the new version is submitted.

### 6.6 Correction of a mistaken upload

- Never edit or delete the mistaken file.
- Upload a replacement as a new evidence version and mark the mistaken version `superseded` with a reason.
- The mistaken version remains visible to authorized staff and in audit history.

### 6.7 Current implementation gap

Current `evidence_files` is immutable by construction (UUID key, unique storage key, SHA-256) and the check-in download path verifies the hash. But:

- `checkin_event_id` is `NOT NULL`, so evidence cannot exist independently of a check-in/out event.
- There is no `version_no`, `prior_evidence_id`, or `superseded_by`.
- There is no inspection-evidence upload endpoint; `POST /api/inspections/:id/evidence` only links an existing `evidenceFileId`.
- `inspection_evidence` can link a file to an inspection/finding/action, but it has no reviewer decision and its `register_status` (`uploaded`, `ready_for_review`, `finding_raised`, `corrective_action_open`, `closed`) is a register workflow status, not a review decision.
- The check-in unique key `(visit_id, event_type)` allows at most one check-in and one check-out evidence upload per visit; multiple finding photos cannot be uploaded through that path.

---

## 7. Report revision model

### 7.1 Two independent revision levels

| Level | Unit | Example | Purpose |
|---|---|---|---|
| **Finding/evidence revision** | One finding version plus its evidence versions | Item 001, vA → vB → vC | Records each inspection/reinspection cycle and its decision |
| **Issued report revision** | The whole report snapshot | Rev A → Rev B → Rev C | Publishes an approved, immutable client-facing document |

A finding version must never be confused with a report revision. A report revision may include many unchanged findings and only one or two changed ones.

### 7.2 One continuing report

- `reports` must have a unique constraint on the inspection case (`inspection_id` or future `inspection_case_id`). Current `createReport` has no duplicate check and no such constraint.
- The report number is permanent for the case (`RPT-000123`), while the revision label changes (`Rev A`, `Rev B`, …).
- `reports.current_revision_id` is useful for editing, but it must not be the only pointer used by the portal. Add `latest_issued_revision_id` so a draft correction does not hide the last issued report.

### 7.3 Revision creation

A new revision is created from an explicit **approved state**, not from “whatever is in the tables now”:

1. Select the items to include: all findings in the case, or all findings for the relevant site/scope.
2. For each finding, resolve the **latest accepted/closed version** and its approved evidence version.
3. Record a `report_revision_items` row per finding with:
   - `finding_id`,
   - `finding_version_id` included,
   - `evidence_version_id` included (or null),
   - `change_type` (`unchanged`, `updated`, `added`, `closed`, `removed`),
   - `previous_revision_item_id` (for diff provenance).
4. Store a full `snapshot_json` of the generated document data for immutability and reproducibility.
5. Generate Word/PDF files under `reports/<reportId>/rev-<revisionId>.*`; store SHA-256 hashes.
6. Transition `draft` → `submitted` → `approved` → `issued`.

### 7.4 Unchanged vs changed items

- **Unchanged:** the same accepted finding version and evidence version as the previous issued revision. Carry forward the version IDs and mark `change_type = 'unchanged'`.
- **Changed:** a newer accepted finding version or evidence version, a new finding, a closure, or a corrected description. Mark `change_type = 'updated' | 'added' | 'closed'`.
- **Removed/withdrawn:** only with an explicit reason; never silently drop an item from a revision. Mark `change_type = 'removed'` and retain the prior revision reference.

The UI and PDF use this map to avoid repetition: full detail for changed items, a compact carried-forward table for unchanged items.

### 7.5 Immutability

- An issued revision’s row is frozen: no status change, no snapshot change, no file overwrite.
- The PDF/Word files are addressed by revision ID and hashed; `getRevisionFile` already verifies the hash and uses a separator-safe path guard (`reports.service.ts:454-462`), which is better than the evidence path guard.
- A correction creates a **new revision** with `previous_revision_id` and `correction_reason`; it does not mutate the issued one.
- Old issued PDFs remain downloadable to staff and clients (client only for issued revisions).

### 7.6 Current implementation gap

- No unique report per inspection; repeated `createReport` is possible.
- No `report_revision_items`; the snapshot is a flat finding list with an evidence count. It cannot prove which evidence version was included or reproduce the photographs.
- No `change_type`/diff; every revision regenerates all findings from current rows.
- `createCorrection` has no “report must be issued” guard and immediately sets `reports.status = 'draft'`, hiding the last issued report from the portal.
- `buildReportData` uses the single inspection `visit_id` and `inspection.employee_id`; a multi-visit case would misreport the visit and auditor unless the case/visit model is added.
- `report_revisions` has `previous_revision_id` and `correction_reason`, which are good foundations, but no revision label (`A/B/C`) and no item-level provenance.
- The generated PDF is explicitly provisional (`reports.service.ts:263`) and lists findings as plain text, with no photographs, item register, or reinspection history.

---

## 8. Proposed data model and relationships

### 8.1 Design approach

**Evolve the existing schema, do not replace it.** The identity, client, site, employee, visit, check-in, evidence-file, report, and portal tables are usable. Add case/visit separation and version tables around them.

### 8.2 Reuse `inspections` as the continuing case

Add to `inspections`:

| Column | Type | Notes |
|---|---|---|
| `inspection_reference` | `VARCHAR(40)` unique | Permanent human-readable reference, e.g. `INS-2026-000123` |
| `client_id` | `BIGINT UNSIGNED` FK | Derived from site but stored for scoping and querying |
| `scope` | `TEXT` | Inspection scope / terms of reference |
| `case_status` | `ENUM('draft','in_progress','awaiting_review','reinspection_required','report_pending','closed','cancelled')` | Replaces the overloaded `status` for case-level meaning |
| `closed_at` | `DATETIME NULL` | Set on closure |
| `current_report_id` | `BIGINT UNSIGNED NULL` | FK to the continuing report |
| `visit_id` | make `NULL` | Legacy pointer to the first visit; new `inspection_visits` is authoritative |

`status` (draft/submitted/amended) should be deprecated or mapped to `case_status`.

### 8.3 New `inspection_visits`

| Column | Type | Notes |
|---|---|---|
| `id` | PK | |
| `inspection_id` | FK → `inspections` | The continuing case |
| `site_visit_id` | FK → `site_visits`, unique | Every physical visit remains its own permanent record |
| `visit_sequence` | `INT` | 1 = initial, 2+ = reinspection |
| `visit_type` | `ENUM('initial','reinspection','follow_up')` | |
| `inspection_date` | `DATETIME` | |
| `auditor_employee_id` | FK → `employees` | Auditor for this visit |
| `status` | `ENUM('planned','in_progress','submitted','reviewed','closed','cancelled')` | |
| `created_by_user_id`, timestamps | | |

Unique `(inspection_id, visit_sequence)` and unique `site_visit_id`.

### 8.4 Findings as the stable register

Extend `findings`:

| Column | Type | Notes |
|---|---|---|
| `finding_number` | `VARCHAR(20)` | Stable per case, e.g. `001`; unique `(inspection_id, finding_number)` |
| `location` | `VARCHAR(200) NULL` | Location or area |
| `equipment_tag` | `VARCHAR(100) NULL` | Equipment/asset identifier |
| `first_raised_inspection_visit_id` | FK → `inspection_visits` | Where the defect was first recorded |
| `current_status` | `ENUM('draft','submitted','accepted','rejected','reinspection_required','closed')` | Replaces the current mixed status enum |
| `reinspection_required` | `TINYINT(1)` | Reviewer-set flag |
| `closed_at` | `DATETIME NULL` | |

Keep `severity`, `category`, `title`, `assigned_to_user_id`, and audit fields. `inspection_item_id` can remain for correlation with the checklist.

### 8.5 New `finding_versions`

| Column | Type | Notes |
|---|---|---|
| `id` | PK | |
| `finding_id` | FK → `findings` | |
| `version_no` | `INT` | 1, 2, 3… displayed as A, B, C |
| `inspection_visit_id` | FK → `inspection_visits` | Cycle in which submitted |
| `inspector_description` | `TEXT` | Version-specific |
| `inspector_remarks` | `TEXT NULL` | |
| `submitted_at` | `DATETIME NULL` | |
| `submitted_by_user_id` | FK → `users` | |
| `review_status` | `ENUM('pending','accepted','rejected','reinspection_required')` | Latest decision summary |
| `reviewer_comments` | `TEXT NULL` | |
| `reviewed_by_user_id` | FK → `users` | |
| `reviewed_at` | `DATETIME NULL` | |
| `created_at`, `updated_at` | | |

Unique `(finding_id, version_no)`. Once `submitted_at` is set, the version is immutable.

Optional append-only `finding_reviews` table for a full decision history (decision, comments, reviewer, timestamp, supersedes). This is recommended if a reviewer may change a decision; the `review_status` on the version remains the current summary.

### 8.6 New `evidence_versions`

| Column | Type | Notes |
|---|---|---|
| `id` | PK | |
| `finding_id` | FK → `findings` | |
| `finding_version_id` | FK → `finding_versions` | Cycle |
| `evidence_file_id` | FK → `evidence_files`, unique | Immutable bytes |
| `evidence_version_no` | `INT` | Per finding, A/B/C |
| `prior_evidence_version_id` | FK → self, nullable | Chain |
| `description` | `TEXT NULL` | Photo caption/observation |
| `uploaded_by_user_id` | FK → `users` | |
| `server_received_at` | `TIMESTAMP` | Authoritative time |
| `review_status` | `ENUM('pending','accepted','rejected','superseded')` | |
| `superseded_by_evidence_version_id` | FK → self, nullable | |
| `created_at` | | |

Unique `(finding_id, evidence_version_no)`. Existing `inspection_evidence` rows can be migrated into this table.

### 8.7 `evidence_files` changes

- Make `checkin_event_id` nullable or add a polymorphic owner (`inspection_evidence`/`finding_version`); inspection evidence is not always a check-in selfie.
- Keep `storage_key` unique, `sha256_hash`, `content_type`, `size_bytes`, `uploaded_by_user_id`, `created_at`, `metadata_json`.
- Never update the file or hash. A replacement is a new row.

### 8.8 `corrective_actions` changes

- Add `finding_id` (already present) and `finding_version_id` (the version that raised it).
- Align statuses: `open`, `in_progress`, `completed`, `verified`, `closed`, plus `rejected` for a failed verification.
- Add `completion_evidence_version_id` and `waiver_reason` for formal resolution.
- Keep owner, target date, completion notes, verified-by/at.

### 8.9 `reports` and `report_revisions`

Add to `reports`:

- `inspection_id` unique (after dedupe).
- `latest_issued_revision_id` (portal-safe pointer).
- Keep `current_revision_id` for editing.

Add to `report_revisions`:

- `revision_label` (`A`, `B`, `C`) or derive from `revision_number`.
- `change_summary` (`TEXT`).
- `is_frozen` / issued immutability flag (or rely on status).
- `based_on_revision_id` (existing `previous_revision_id` can serve).

New `report_revision_items`:

| Column | Type | Notes |
|---|---|---|
| `id` | PK | |
| `report_revision_id` | FK | |
| `finding_id` | FK | |
| `finding_version_id` | FK | Exactly what was published |
| `evidence_version_id` | FK, nullable | Latest approved photo |
| `change_type` | `ENUM('unchanged','updated','added','closed','removed')` | Drives the PDF layout |
| `previous_revision_item_id` | FK, nullable | Provenance |
| `display_order` | `INT` | Register ordering |

Unique `(report_revision_id, finding_id)`.

### 8.10 Relationship summary

```
clients 1─* sites 1─* site_visits 1─1 inspection_visits *─1 inspections (case)
                                                   │
                                                   └─* findings 1─* finding_versions 1─* evidence_versions *─1 evidence_files
                                                                  │
                                                                  └─* corrective_actions

inspections 1─1 reports 1─* report_revisions 1─* report_revision_items *─1 finding_versions
report_revisions 1─* report_review_comments
audit_events (polymorphic: case, visit, finding, version, evidence, decision, report revision)
```

### 8.11 Constraint and indexing notes

- Use `InnoDB` and `utf8mb4` consistently with existing tables.
- Keep FK actions `RESTRICT` for audit-bearing parents; use `CASCADE` only for pure child rows that cannot exist independently (for example, `report_revision_items`).
- Unique indexes: case reference; `(inspection_id, finding_number)`; `(finding_id, version_no)`; `(finding_id, evidence_version_no)`; `site_visit_id`; `(inspection_id, visit_sequence)`; `reports.inspection_id`; `(report_revision_id, finding_id)`.
- Index review queues on `(review_status, submitted_at)` and `(case_status, updated_at)`.
- Keep snapshots in `LONGTEXT`/`JSON` compatible with MariaDB 10.4; do not rely on native JSON functions in 10.4 for critical logic.

---

## 9. Existing implementation gap analysis

Legend: **Implemented** = present and evidenced in source; **Partial** = pieces exist but do not meet the requirement; **Missing** = no implementation; **Cannot verify** = requires database/runtime or real data.

### 9.1 Requirement 1 — Permanent inspection identity

| Capability | Status | Evidence |
|---|---|---|
| Permanent inspection reference | **Missing** | `inspections` has only numeric `id`; no reference column (`007_create_inspection_schema.sql:3-30`) |
| Client on inspection | **Partial** | Client is reachable via `site_id → sites.client_id`, but not stored on `inspections` (`007:5-6`) |
| Site | **Implemented** | `inspections.site_id` FK (`007:5, 24`) |
| Assigned auditor | **Implemented** | `inspections.employee_id` FK (`007:7, 25`) |
| Initial inspection date | **Implemented** | `inspections.inspection_date` (`007:10`) |
| Inspection scope | **Missing** | No scope field; only free-text `summary`/`notes` (`007:11-12`) |
| Report revision history | **Partial** | `reports`/`report_revisions` exist (`009`), but not tied to a continuing case and no item-level history |
| Reinspection links to original | **Partial** | `reinspection_of_inspection_id` FK (`007:8, 26`); `createInspection` accepts it (`inspections.service.ts:181-193`); no validation, no finding/evidence link, and the reinspection is a separate inspection |
| Every physical visit permanent | **Implemented** | `site_visits`, `checkin_events`, `evidence_files` (`005:24-50`, `006:3-40`) |

**Verdict:** Partial. The visit foundation is solid; the continuing inspection identity is missing.

### 9.2 Requirement 2 — Inspection findings register

| Capability | Status | Evidence |
|---|---|---|
| Permanent item number | **Missing** | `findings` has no `finding_number`; `inspection_items.item_reference` is nullable and not unique (`007:32-47`) |
| Location / equipment tag | **Missing** | No columns |
| Inspection point / category | **Partial** | `findings.category`, `inspection_items.category` (`007:35, 56`) |
| Inspector description | **Implemented** | `findings.description` (`007:54`); but single mutable value, not versioned |
| Initial photograph(s) | **Partial** | Evidence can be linked via `inspection_evidence` (`007:99-115`), but only existing check-in files, no inspection upload, no multi-photo version |
| Evidence upload timestamps | **Partial** | `evidence_files.created_at` (`006:35`); no per-version inspection timestamp |
| Inspector remarks | **Partial** | `inspection_evidence.remark` (`015:5`), `inspection_items.notes`; not versioned |
| Finding status | **Partial** | `findings.status` is `open/in_progress/resolved_pending_verification/verified/closed` (`007:57`), not the required six states |
| Corrective action | **Implemented** | `corrective_actions` (`007:73-97`) with owner, target date, completion, verification |
| Reinspection requirements | **Missing** | Only `reinspection_notes` text on corrective actions (`007:84`); no structured flag/decision |
| Reviewer comments and decision | **Partial** | Report-level comments only (`009:58-67`); no per-finding decision or comment |
| Role-based status control | **Partial** | Permissions exist, but `updateFinding` accepts any status from any `findings.manage` holder (`inspections.service.ts:397-415`); no submit/review separation |

**Verdict:** Partial. The register is an early defect list, not a versioned item register.

### 9.3 Requirement 3 — Evidence version history

| Capability | Status | Evidence |
|---|---|---|
| Open existing finding on revisit | **Partial** | The UI/API can update a finding by ID, but there is no “version” concept |
| Upload new photograph(s) | **Missing for inspections** | Evidence is created only by check-in/out (`checkin.service.ts:137-157`, `226-253`); `POST /inspections/:id/evidence` only links an existing file (`inspections.routes.ts:233-248`) |
| New inspection description | **Partial** | `inspection_evidence.description` is mutable (`015:4`), not versioned |
| Server upload timestamp and uploader | **Implemented** | `evidence_files.created_at`, `uploaded_by_user_id` (`006:34-35`) |
| Link new evidence to prior version | **Missing** | No `prior_evidence_id`/version columns |
| Preserve original image and SHA-256 | **Implemented** | UUID storage keys, SHA-256 (`006:30-36`); download verifies hash (`checkin.routes.ts:172-181`) |
| Latest visible by default | **Partial** | Register lists all entries; no version/latest concept |
| Authorized users can view earlier evidence | **Partial** | Evidence read permissions exist (`006:43-61`); no version history UI |
| Never overwrite/delete prior evidence | **Implemented by construction** | New UUID per upload; no update/delete paths found |

**Verdict:** Partial. The file layer is safe; the versioning and inspection-upload layer is missing.

### 9.4 Requirement 4 — Individual findings and report revisions

| Capability | Status | Evidence |
|---|---|---|
| Finding/evidence revisions (A/B/C) | **Missing** | No version tables |
| Issued report revisions (Rev A/B/C) | **Partial** | `report_revisions` with `revision_number`, `previous_revision_id`, `snapshot_json`, hashes (`009:24-54`) |
| New revision incorporates approved changes | **Partial** | `createCorrection` rebuilds from current rows (`reports.service.ts:408-447`); no item map, no change tracking |
| Unchanged items retain previous accepted evidence/status | **Missing** | No carry-forward model |
| Changed items show latest approved evidence/status | **Partial** | Snapshot reads current findings only; no evidence detail (`buildReportData`, `reports.service.ts:99-189`) |
| Previous issued PDFs immutable and accessible | **Partial** | Files are revision-addressed and hashed; `getRevisionFile` verifies hash (`449-470`); no explicit “frozen” flag, but no overwrite path found. Portal exposes only issued revisions, but hides all when a correction sets report status to draft |
| One continuing report per inspection | **Missing** | No unique constraint; `createReport` has no duplicate check (`272-321`) |

**Verdict:** Partial. Revision plumbing exists, but the semantic model (one report, item-level provenance, change carry-forward) is missing.

### 9.5 Requirement 5 — Reinspection workflow

| Step | Status | Evidence |
|---|---|---|
| 1. Initial inspection | **Implemented** | `createInspection` + `site_visits` |
| 2. Inspector submits evidence | **Partial** | Submission exists (`submitInspection`), evidence only via check-in |
| 3. Reviewer accepts/rejects individual items | **Missing** | No per-item decision; `updateFinding` is a generic status update |
| 4. Rejected items require corrective action | **Partial** | Corrective actions exist but are not required by a rejection transition |
| 5. Reinspection scheduled/assigned | **Partial** | A new visit can be scheduled; no `visit_type`, no required flag, no automatic link |
| 6. Inspector revisits same item | **Partial** | Same finding can be edited, but no new version; UI has “Create reinspection” which creates a new inspection |
| 7. New visit and evidence recorded | **Partial** | New visit possible; evidence only via check-in; no per-item link |
| 8. Reviewer accepts/rejects again | **Missing** | No decision history |
| 9. Approved changes in next report revision | **Partial** | Correction mechanism exists; no automated carry-forward/diff |
| 10. Final closure only when all items accepted/resolved | **Missing** | No case closure guard |
| Repeated cycles without losing history | **Missing** | No version tables |

**Verdict:** Missing/Partial. The workflow is not enforceable end to end.

### 9.6 Requirement 6 — Webpage and PDF format

| Capability | Status | Evidence |
|---|---|---|
| Inspector inspection details | **Partial** | Flat list (`App.tsx:550-607`); no case header, scope, or visit context |
| Findings table | **Partial** | Findings are added via prompts but not listed in a table (`584-592`) |
| Image upload and preview | **Partial** | Check-in file input (`518`) and evidence register images (`617-669`); no inspection evidence upload |
| Description/remarks fields | **Partial** | Evidence-register textareas (`637-650`) |
| Current status | **Partial** | Raw status strings shown |
| Reinspection history | **Missing** | No UI |
| Submit-for-review action | **Partial** | Inspection submit button (`578-583`) |
| Reviewer comparison UI | **Missing** | No reviewer UI |
| Individual accept/reject actions | **Missing** | No UI or API decision endpoint |
| Reviewer comments | **Missing at item level** | Report comments only |
| Pending reinspection list | **Missing** | No queue |
| Report revision approval | **Partial** | Buttons with prompt-based revision IDs (`720-723`) |
| Issued PDF cover/register/photos/history/revision summary | **Missing/Provisional** | PDF is plain text (`reports.service.ts:230-263`) |

**Verdict:** Partial. The UI is an administrative prototype, not an inspection workspace.

### 9.7 Requirement 7 — Client portal

| Capability | Status | Evidence |
|---|---|---|
| Issued reports list | **Implemented (API + basic UI)** | `portal.routes.ts:49-62`; `App.tsx:785-786` |
| Report detail | **Implemented (API), missing UI** | `portal.routes.ts:64-75`; UI only lists |
| Issued revision download | **Implemented (API), missing UI** | `portal.routes.ts:77-99` |
| Revision history | **Missing UI** | API can fetch a revision by ID but no history list |
| Findings/photos/status presentation | **Missing** | Portal returns report/revision JSON, not a client-safe register |
| Correction while preserving last issued access | **Broken** | `createCorrection` sets report to `draft`; portal requires `issued` (`reports.service.ts:429`, `portal.routes.ts:57, 70, 87`) |

**Verdict:** Partial. Tenant isolation is sound; presentation and revision continuity are missing.

### 9.8 Cross-cutting gaps

| Area | Status | Evidence |
|---|---|---|
| Audit trail for every important action | **Partial** | Create/update/submit/approve/issue are audited; evidence upload, download, per-item decision, and reinspection scheduling are not |
| Object-level authorization | **Partial / defective** | Phase 47 found `PUT /api/inspections/evidence/:id` open to any authenticated user, and finding/action updates without ownership checks (`inspections.routes.ts:181-216, 258-268`) |
| Immutability enforcement | **Partial** | Files/hashes are append-only by convention; no DB trigger or service guard preventing edits to submitted versions or issued revisions |
| Idempotency/concurrency | **Partial** | Check-in has idempotency; finding submission and version creation have no idempotency key or optimistic lock |
| PDF evidence reproduction | **Missing** | Snapshot contains only `evidenceCount` (`reports.service.ts:146-150, 185-187`) |
| Tests for the required workflow | **Missing** | Inspections tests cover create/item/finding/submit/amend only; reports tests cover create/submit/review/approve/issue/correction (`inspections.integration.test.ts`, `reports.integration.test.ts`) |

### 9.9 Cannot verify without database/runtime

- Actual row counts and whether any inspection already has multiple reports.
- Whether existing reinspection chains contain findings that would need reparenting.
- Whether any issued report’s `snapshot_json` differs from the current live rows (expected for historical revisions).
- Actual existing evidence files, hashes, and metadata.
- Current migration state (last verified 15 applied / 0 pending before the crash).
- Any runtime constraint, index behavior, or query plan on MariaDB 10.4.
- Browser behavior of the current UI.

### 9.10 Requirement scorecard

| Requirement | Status | Architectural change required? |
|---|---|---|
| 1. Permanent inspection identity | **Partial** | Yes — case/visit split, reference, client, scope, case status |
| 2. Findings register | **Partial** | Yes — stable item numbers, per-item versions, decisions |
| 3. Evidence version history | **Partial (file layer only)** | Yes — evidence versions, prior links, inspection upload |
| 4. Finding vs report revisions | **Partial** | Yes — one report/case, revision item map, carry-forward |
| 5. Reinspection workflow | **Missing/Partial** | Yes — structured decisions, visits, closure guard |
| 6. Webpages and PDF | **Partial** | Mostly UI/reporting, plus data model above |
| 7. Client portal | **Partial** | UI plus `latest_issued_revision_id` and client-safe register |
| Audit/security | **Partial** | Decisions/uploads/downloads audit; object-level guards |

---

## 10. Proposed PDF format

### 10.1 Principles

- One canonical detailed block per finding; no repeated photographs.
- Changed items receive full detail; unchanged items receive a compact carried-forward row.
- Every issued PDF is immutable, page-numbered, and hashed.
- The PDF must be reproducible from the revision snapshot and item map, not from live mutable rows.

### 10.2 Page structure

**Cover page**

```
SITE AUDIT REPORT
Report RPT-000123 · Revision B
Inspection INS-2026-000123

Client: …            Site: … (SITE-001)
Lead auditor: …      Inspection dates: 2026-05-04 → 2026-07-02
Issued: 2026-07-10   Status: Issued
Prepared by: …       Reviewed by: …       Approved by: …
Document control: SHA-256 … · Revision history: A (2026-05-20), B (2026-07-10)
```

**1. Executive summary** — scope, inspection outcome, number of items, accepted/rejected/closed counts, key changes since the previous revision.

**2. Findings register (summary table)**

| Item | Location / tag | Category | Status | Corrective action | Reinspection | Change |
|---|---|---|---|---|---|---|
| 001 | Roof plant | Fire | Accepted | Completed/verified | Visit 2 | Updated in Rev B |
| 002 | Pump room | Electrical | Closed | Verified | — | Unchanged since Rev A |
| 003 | Lobby | Egress | Closed | — | — | Unchanged since Rev A |

**3. Detailed findings — changed items only**

For each changed/added item:

- Item number, location/tag, category, severity, current status.
- Inspector description for the **latest accepted version**.
- Corrective action and verification.
- Reinspection requirement and outcome.
- Photographs: latest approved evidence version, with:
  - caption,
  - server receive timestamp,
  - uploader,
  - SHA-256 (short form in the caption, full value in an appendix or metadata block),
  - capture metadata (make/model/date/GPS where approved for disclosure).
- Evidence history (compact): `vA — 2026-05-04 — rejected — comment`; `vB — 2026-06-11 — rejected`; `vC — 2026-07-02 — accepted`.
- Reviewer decision and comments (client-appropriate).

**4. Unchanged items — carried forward**

A compact table, not repeated photo pages:

| Item | Location | Status | Last accepted in | Note |
|---|---|---|---|---|
| 003 | Lobby | Closed | Rev A | No change |

Optionally include a small thumbnail only if the business requires visual continuity; the default is a reference to the revision where the evidence was first published.

**5. Reinspection history**

Per item with more than one version:

```
Item 001 — Roof plant
  Visit 1 · 2026-05-04 · vA · Rejected · Reviewer: …
  Visit 2 · 2026-06-11 · vB · Rejected · Reviewer: …
  Visit 3 · 2026-07-02 · vC · Accepted · Reviewer: …
```

**6. Revision summary**

- Why this revision exists (correction reason or scheduled update).
- Added / updated / closed / unchanged item counts.
- Previous revision reference and issue date.
- Explicit statement that previously issued revisions remain valid historical documents.

**7. Appendix — evidence integrity**

- Hash table for each included photograph and the PDF itself.
- Page numbering and “Issued copy — immutable” footer.
- Optional QR/reference to the case and revision.

### 10.3 Repetition control

- Full detail only for changed items.
- Unchanged items appear once in the summary and once in the carried-forward table; no duplicate photographs.
- Evidence history is a compact timeline; full-size historical photos are available in the system, not necessarily printed in every revision.
- The revision summary tells the reader exactly what changed, so they do not have to diff the document visually.

---

## 11. Security and authorization requirements

### 11.1 New/renamed permissions

Keep existing keys where practical; add:

| Permission | Purpose |
|---|---|
| `inspections.cases.read` | Read a case and its visits |
| `inspections.cases.manage` | Create/edit case metadata and scope |
| `findings.create` | Raise a finding in an assigned visit |
| `findings.update_draft` | Edit a draft finding version |
| `findings.submit` | Submit a finding version for review |
| `findings.review` | Accept/reject/require reinspection |
| `findings.close` | Close an accepted item |
| `evidence.upload` | Upload inspection evidence |
| `evidence.review` | Accept/reject evidence as part of a finding decision |
| `evidence.read_history` | View prior versions and decisions |
| `reinspections.schedule` | Schedule/assign a reinspection visit |
| `reports.revision.prepare` | Create a draft revision |
| `reports.revision.approve` | Approve a revision |
| `reports.revision.issue` | Issue a revision |
| `portal.reports.read` | Client issued-report access |

Existing permissions can be mapped: `inspections.read_self`/`read`, `findings.manage`, `corrective_actions.*`, `reports.*`, `client_portal.read`, `evidence.read_own`/`read`.

### 11.2 Role matrix (target)

| Action | Auditor | Audit Manager | Coordinator | HR | Admin | Client |
|---|---|---|---|---|---|---|
| Create case | ✓ (assigned) | ✓ | ✓ | — | ✓ | — |
| Edit scope/case metadata | — | ✓ | ✓ | — | ✓ | — |
| Schedule visit/reinspection | — | ✓ | ✓ | — | ✓ | — |
| Raise/edit draft finding | ✓ (own visit) | ✓ | — | — | ✓ | — |
| Upload evidence | ✓ (own finding) | ✓ | — | — | ✓ | — |
| Submit finding/visit | ✓ (own) | ✓ | — | — | ✓ | — |
| Accept/reject/reinspection | — | ✓ | — | — | ✓ | — |
| Verify corrective action | — | ✓ | — | — | ✓ | — |
| Prepare report revision | — | ✓ | — | — | ✓ | — |
| Approve/issue revision | — | ✓ | — | — | ✓ | — |
| Read case/findings | own | all | read | read | all | — |
| Portal issued reports | — | — | — | — | — | own client |

### 11.3 Object-level authorization

Every endpoint must resolve and check the object, not just the permission:

- Auditor may access only cases/visits where `employee_id` matches their employee record (or an explicit assignment).
- Reviewer/admin may access all cases within their authorized scope (currently global; introduce client/site scoping if required).
- Client may access only `client_id` matching `users.client_id` and only issued revisions.
- Evidence upload must verify the finding belongs to the caller’s case/visit.
- Decision endpoints must verify the caller is not the submitter when separation of duties is enforced.
- Use 404 (not 403) for cross-tenant resources where disclosure is a concern.

### 11.4 Immutability and integrity

- `evidence_files`, submitted `finding_versions`, and issued `report_revisions` are append-only.
- No `UPDATE`/`DELETE` on file bytes or hashes; replacement creates a new row/version.
- Enforce at the service layer and, where feasible, with DB triggers or restricted grants.
- Re-verify SHA-256 on every download (already done for evidence and report files).
- Path guards must use `path.relative`/separator-safe checks (the report path guard is good; the evidence path guard needs the Phase 47 fix).

### 11.5 CSRF, sessions, and audit

- Every mutation (including decisions, uploads, and report transitions) must be CSRF-protected. Phase 47 found only logout, check-in, and check-out are protected; this must be closed before the workflow is exposed.
- Every important action emits an `audit_events` row: case created, visit scheduled, finding created, version submitted, evidence uploaded, decision made, corrective action updated/verified, revision created/submitted/approved/issued, report downloaded.
- Audit metadata must not contain secrets or raw file contents.
- Session/account rules from Phase 47 apply: no MFA, no idle timeout, and deactivation does not disable login. Fix these before pilot.

### 11.6 Privacy

- EXIF/GPS is personal data; define retention and client-disclosure rules.
- Client portal must hide internal comments, draft evidence, staff notes, and rejected evidence.
- Evidence retention/deletion requires an approved policy; no ad-hoc deletion.

---

## 12. Implementation plan with test acceptance criteria

### 12.1 Phasing

| Phase | Scope | Exit criteria |
|---|---|---|
| **48A — Design approval** | Approve this document, status matrix, role matrix, PDF policy, and migration strategy | Written approval; no code changes |
| **48B — Additive schema** | New tables/columns/indexes/FKs; no data mutation; no drops | Migration runs on a restored copy; schema diff reviewed; rollback script tested |
| **48C — Backfill rehearsal** | Map existing inspections/reinspection chains, findings, evidence, reports to the new model on a **copy** | Dry-run counts reconcile; no orphan versions; report/case uniqueness verified; operator sign-off |
| **48D — API and services** | Case/visit endpoints, finding versions, evidence versions, decisions, corrective actions, report revision item map, portal | Integration tests pass; object-level authorization matrix passes; audit events verified |
| **48E — Inspector UI** | Case workspace, findings table, upload/preview, version history, submit | Manual acceptance with synthetic auditor on desktop and mobile |
| **48F — Reviewer UI and PDF** | Queue, comparison, decisions, pending reinspection, revision approval, PDF layout | Manual acceptance with synthetic reviewer; PDF content and hash verified |
| **48G — Portal and pilot** | Client report list/detail/revision download, client-safe register | Tenant-isolation tests; client acceptance with synthetic account |

### 12.2 Backfill strategy (conceptual)

1. For each root `inspections` row (`reinspection_of_inspection_id IS NULL`), create/retain one case with a generated `inspection_reference`.
2. For each child row in the reinspection chain, create an `inspection_visit` linked to its `site_visit_id`, with `visit_sequence` derived from the chain order.
3. Reparent all findings, evidence links, and reports from child inspections to the root case; record the originating visit on each finding version.
4. Create version 1 for every existing finding from its current description/status; map the current status to the new six-state model using an explicit table.
5. Convert existing `inspection_evidence` rows into `evidence_versions` with `version_no = 1` (or sequence by created_at), preserving `evidence_file_id`, description, remark, timestamps, and uploader.
6. Deduplicate reports per case: retain the most recent issued report as the continuing report; mark others as historical/archived with an explicit flag. This decision requires operator review and must not be automated silently.
7. Add uniqueness constraints only after the backfill reconciles.
8. Keep the old columns/tables until the new path is verified; drop nothing in the first release.

### 12.3 Test acceptance criteria

**Schema and migration**

- Migration is additive and idempotent; rollback restores the prior schema.
- Unique constraints reject duplicate case references, duplicate item numbers, duplicate version numbers, and more than one report per case.
- Existing rows are not lost; counts and checksums reconcile.

**Case and visit**

- Create a case with a permanent reference; the reference cannot change.
- Schedule an initial visit and a reinspection visit; each maps to a distinct permanent `site_visits` record and check-in/check-out evidence.
- A reinspection does not create a new case or a new report.
- Every visit remains queryable with its own evidence.

**Findings register**

- Item numbers are stable across versions and cycles.
- Each finding can be accepted/rejected independently of others.
- Rejecting item 001 does not change item 002.
- A finding cannot be submitted without evidence.
- A closed item can be reopened only through a new version plus an audit event.

**Evidence versioning**

- Uploading a new photograph creates a new version with a new file row and a distinct SHA-256 (or a distinct row even if bytes are identical).
- The prior file remains byte-identical and downloadable; its hash still verifies.
- The new version links to the prior version.
- Latest is shown by default; history is visible to authorized users.
- No update/delete path exists for submitted evidence.
- Cross-tenant evidence linking is rejected.

**Review decisions**

- Auditor cannot accept/reject their own submitted version when separation of duties is enforced.
- Reviewer comments are required for reject/reinspection.
- Every decision creates an audit event.
- A rejected item cannot be closed without a new accepted version or a formal waiver.
- Client cannot call any decision endpoint.

**Report revisions**

- Exactly one report exists per case.
- Rev B includes the latest accepted version for changed items and the prior accepted version for unchanged items.
- The revision item map records `unchanged`/`updated`/`added`/`closed` correctly.
- Issuing freezes the revision and files; any edit attempt fails.
- The issued PDF hash matches the stored hash and remains stable across downloads.
- Starting a correction does not hide the last issued revision from the portal.
- Old issued revisions remain downloadable to staff and to the client.

**PDF**

- Cover page contains report number, revision, inspection reference, client/site, dates, approval information, and document control.
- Findings register lists all items.
- Changed items show photographs and descriptions; unchanged items are compact and not duplicated.
- Reinspection history is present for multi-version items.
- Revision summary accurately describes the delta.
- Page numbers and “issued copy” footer are present.

**Client portal**

- Client sees only its own issued reports.
- Client cannot access drafts, internal comments, rejected evidence, or another client’s data.
- Revision history lists only issued revisions.
- Download returns the correct issued file and verifies its hash.

**Security**

- Authorization matrix passes for auditor, reviewer, coordinator, HR, admin, and client.
- CSRF is enforced on every mutation.
- Rate limiting, session, and account rules from Phase 47 are not weakened.
- Audit trail covers every transition and download.

**Performance and reliability**

- Review queue queries are indexed and respond within the pilot target.
- Concurrent submissions of the same item cannot create duplicate version numbers (unique constraint plus transaction).
- A failed upload does not leave an orphan file record or a dangling version.
- A database outage produces a controlled error, not an unhandled rejection.

### 12.4 Out of scope for Phase 48 implementation

- Offline mobile capture and background sync.
- External client notifications/email.
- Digital signatures beyond the recorded approval identity.
- Automated retention deletion.
- OCR/auto-classification of photographs.
- Multi-tenant organisation hierarchy beyond the current client model.

---

## 13. Database/runtime limitations

- **MariaDB is stopped** following the 2026-11-05 crash; no database connection, query, migration, backup, or restore was attempted in Phase 48.
- **No runtime verification is possible.** Everything in this document is based on static source and migration inspection. Actual row counts, existing reinspection chains, duplicate reports, and data quality are unknown.
- **No schema changes were made.** All table/column proposals are conceptual. The current database still has the Phase 47 schema (last verified 15 migrations applied / 0 pending before the crash).
- **No migrations may be run** until database recovery approvals (Phase 44 A1–A11) and a verified backup/restore exist.
- **Backfill must be rehearsed on a restored copy**, never first on the live database. The reinspection-chain collapse and duplicate-report resolution require operator review and data reconciliation.
- **Phase 45 preservation** (`C:\Users\Bhuvan Malekar\SAM-preservation\phase45_20261105_090655`) remains untouched; it is a cold copy on the same physical disk, not a logical backup or restore proof.
- **Off-machine preservation is still blocked** (Phase 46); no approved destination is available.
- **MariaDB 10.4 compatibility:** use `LONGTEXT`/`JSON`-compatible columns, avoid relying on newer JSON operators for critical logic, and respect InnoDB index-length limits for `utf8mb4`. `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` is supported, but every migration must still be rehearsed.
- **File storage is relative to `process.cwd()`** (`UPLOAD_DIR`); the deployment working directory must be fixed before evidence/report paths can be considered stable.
- **The Phase 47 security findings remain open**, including object-level authorization gaps and incomplete CSRF coverage. The new workflow must not be exposed until those are fixed.
- **No browser acceptance was performed** for this design; the layouts in §3–§5 are proposals, not verified screens.

---

## Final recommendation

**The current SAM structure can support a single-visit inspection prototype, but it cannot support the required continuing inspection, repeated defect reinspection, evidence-version history, and controlled report-revision workflow without architectural changes.**

The existing foundations are worth keeping:

- clients, sites, employees, and permanent `site_visits`;
- check-in/check-out events and immutable, hashed evidence files;
- the inspection/finding/corrective-action domain and RBAC;
- the report/revision file pipeline with SHA-256 verification;
- the client portal’s tenant isolation.

The required extension is specific and bounded:

1. **Reuse `inspections` as the continuing case** and add a permanent reference, client, scope, case status, and `inspection_visits` linking every physical visit.
2. **Promote findings to a stable register** with permanent item numbers and per-cycle `finding_versions` carrying description, remarks, submission, and reviewer decision.
3. **Add append-only evidence versions** with prior-version links and an inspection evidence upload path; never overwrite files or hashes.
4. **Enforce one report per case** and add `report_revision_items` so every issued revision has an immutable, queryable map of which finding/evidence versions it published.
5. **Add a reviewer workflow and closure guard**, with per-item accept/reject/reinspection decisions and audit events.
6. **Fix the portal pointer** so a draft correction does not hide the last issued revision, and expose the issued revision history.

This is an **evolution, not a rewrite**. It should be delivered as an additive schema migration, a rehearsed backfill on a restored copy, then API/UI/PDF changes in that order. Do not retrofit versioning into mutable live rows without a reconciliation step, and do not begin implementation until:

- this design and the status/role matrices are approved;
- the database is recovered and a verified restore exists;
- the Phase 47 High-severity authorization and CSRF findings are remediated;
- an off-machine preservation destination is approved.

**Recommended decision:** approve the additive architecture in §8 and the phased plan in §12, and treat the current implementation as the baseline to extend — not as a structure that can meet the requirement unchanged.
