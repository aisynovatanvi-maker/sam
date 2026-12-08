# SAM Phase 45 — Preservation Report

Status: **PARTIAL SCOPE BY EXPLICIT OPERATOR DECISION — VERIFIED WITHIN THAT SCOPE**
Prepared: 2026-11-05
Repository: `C:\xampp\htdocs\Site audit management`
Database: `sam_dev` (MariaDB 10.4.32)
Preservation set: `C:\Users\Bhuvan Malekar\SAM-preservation\phase45_20261105_090655`

> This is a **preservation milestone only**. It is not a logical backup, not a restore,
> and not evidence that the database is healthy or repaired. No MariaDB process was
> started, stopped, restarted, or repaired. No file inside the original data directory
> was modified, renamed, moved, or deleted.

---

## 1. MariaDB stopped-state evidence (Task A)

Observation time: **2026-11-05 09:06:55 +05:30**

| Check | Result |
|---|---|
| `Get-Process -Name mysqld` | No `mysqld` process |
| `Get-CimInstance Win32_Process -Filter "name='mysqld.exe'"` | No `mysqld.exe` process |
| `tasklist /FI "IMAGENAME eq mysqld.exe"` | "No tasks are running which match the specified criteria" |
| Registered MySQL/MariaDB service | None (XAMPP-managed process only) |
| `C:\xampp\mysql\data\mysql.pid` | Stale 5-byte file, last written 2026-11-05 08:53:15 |
| `C:\xampp\mysql\data\mysqld.dmp` | 176,263 bytes, written 2026-11-05 08:55:08 (crash dump, preserved but not analysed) |

The stopped state was established from **process inspection**, not from the closed TCP
port. Task A passed, so the cold copy was permitted.

---

## 2. Preflight (Task B)

| Item | Value |
|---|---|
| Source | `C:\xampp\mysql\data` |
| Source files (all, including HRMS dirs) | 455 |
| Source bytes (all) | 119,762,535 (114.21 MB) |
| Source subdirectories | 7 (`sam_dev`, `mysql`, `phpmyadmin`, `test`, `performance_schema`, `sce_hrms_core`, `temp_recovery_db`) |
| Reparse points / junctions in source | None |
| Free space on destination volume (`C:`) before copy | 251.13 GB |
| Free space after copy | 251.02 GB |
| Destination | `C:\Users\Bhuvan Malekar\SAM-preservation\phase45_20261105_090655` |
| Destination is outside `C:\xampp\mysql\data` | Yes (verified by prefix check: `inside data dir: False`) |
| Destination pre-existing | No — created new, unique timestamped directory (no overwrite) |
| Write probe on destination | Passed (write, read-back, delete) |
| Timestamp/structure preservation | `robocopy /E /COPY:DAT /DCOPY:DAT` (data, attributes, file and directory timestamps) |

### Scope decision (explicit operator approval)

The data directory contains two HRMS-related databases that are outside the approved
scope and fall under the standing rule "do not access the HRMS project":

| Directory | Files | Size | Decision |
|---|---:|---:|---|
| `sce_hrms_core` | 99 | 5.80 MB | **Excluded** |
| `temp_recovery_db` (HRMS tables: employees, leave, attendance, roles, …) | 25 | 1.13 MB | **Excluded** |

Confirmed by the operator before copying: exclude both directories and record them as
excluded. Everything else in the data directory was copied with no filtering.

---

## 3. Cold preservation copy (Task C)

| Item | Value |
|---|---|
| Source | `C:\xampp\mysql\data` |
| Destination | `C:\Users\Bhuvan Malekar\SAM-preservation\phase45_20261105_090655\datadir-cold` |
| Copy start | 2026-11-05 09:08:11 |
| Copy end | 2026-11-05 09:08:12 (datadir), 09:08:14 (uploads) |
| Tool and options | `robocopy /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /XJ` |
| Exit code (datadir) | 1 — success (files copied, 0 failed) |
| Exit code (uploads) | 1 — success (files copied, 0 failed) |
| Files copied | 331 of 331 in scope (455 − 99 − 25) |
| Bytes copied | 112,494,971 |
| Failed files | 0 |
| Excluded | `sce_hrms_core`, `temp_recovery_db` (approved above) |

Included at the data-directory root: `ibdata1` (79,691,776 bytes), `ibtmp1`
(12,582,912), `ib_logfile0`/`ib_logfile1` (5,242,880 each), `mysql_error.log`,
`mysqld.dmp`, `mysql.pid`, the `mysql` system schema, `phpmyadmin`, `test`,
`performance_schema`, and `sam_dev` (55 files, 3,756,709 bytes).

---

## 4. Copy integrity verification (Task C)

Every in-scope file was hashed on both sides with SHA-256 using long-path-safe
enumeration. Manifests:

- `manifests\datadir-source-sha256.csv`
- `manifests\datadir-destination-sha256.csv`
- `manifests\datadir-compare-summary.txt`

| Check | Source | Destination | Result |
|---|---:|---:|---|
| File count | 331 | 331 | Match |
| Total bytes | 112,494,971 | 112,494,971 | Match |
| Missing files | — | 0 | Pass |
| Extra files | — | 0 | Pass |
| SHA-256 mismatches | — | 0 | Pass |
| Last-write-time mismatches | — | 0 | Pass |

The two independently generated manifest files are **byte-identical**:
SHA-256 `625a8fa6f02e882ee8f0f99e5bef0cfb2fa4866e9929f7eef47ca2a1bae1a412`
(65,134 bytes each). Individual per-file hashes are recorded in the CSV manifests.

No file in scope was missing, unreadable, locked, or mismatched.

---

## 5. SAM uploads preservation (Task D)

| Item | Value |
|---|---|
| Source | `C:\xampp\htdocs\Site audit management\apps\api\uploads` |
| Destination | `...\phase45_20261105_090655\app-evidence\uploads` |
| Files | 516 |
| Bytes | 2,157,342 (2.06 MB) |
| Missing / extra / mismatched | 0 / 0 / 0 (count, size, SHA-256, timestamp) |
| Manifests | `manifests\uploads-source-sha256.csv`, `manifests\uploads-destination-sha256.csv` |

Both uploads manifests are byte-identical:
SHA-256 `f4ca9641171b12742e00071f1f66dfa4905755e9f109b2f174c282e25d09d364`
(74,714 bytes each).

Breakdown: 372 report files (≈2,105.8 KB) and 144 evidence files (≈1 KB) as counted
before the copy.

---

## 6. Configuration, migrations and log preservation (Task D)

| Item | Destination | Files |
|---|---|---:|
| Database migrations | `app-evidence\migrations\` | 15 |
| `.env.example` (template only) | `app-evidence\config\.env.example` | 1 |
| Live MariaDB config (no credentials inside) | `app-evidence\config\my.ini` | 1 |
| XAMPP control config (autostart disabled) | `app-evidence\config\xampp-control.ini` | 1 |
| SAM docs (architecture, database, deployment-runbook, release-gates, phases 41–44) | `app-evidence\docs\` | 8 |
| MariaDB error log | `logs\mysql_error.log` (365,501 bytes) | 1 |
| MariaDB crash dump (not analysed) | `logs\mysqld.dmp` (176,263 bytes) | 1 |
| Stale PID file | `logs\mysql.pid.stale` (5 bytes) | 1 |
| Windows Application events for mysqld (08:50–09:10) | `logs\windows-events-mysqld.txt` (49 entries) | 1 |
| Copy logs and exit codes | `logs\robocopy-*.log`, `logs\copy-exit-codes.txt` | 3 |

App-evidence tree total: **542 files, 2,241,271 bytes** (includes the 516 uploads).
Manifest: `manifests\app-evidence-sha256.csv`.

### Placeholder check on `.env.example`

Only key names were inspected; no values were printed or copied into this report.
`DB_PASSWORD` and `JWT_SECRET` are empty/placeholder. All remaining entries are
non-secret runtime settings (host, port, names, URLs, sizes). No real secret was found
in the template.

### Credential files deliberately not copied

- `.env` — **not copied**. Handling requirement: the operator must back it up through
  the approved secret-management channel (password manager / vault), not into this
  preservation set.
- `browser-test-creds.txt` — **not copied and not read**. Handling requirement: the
  repository owner should delete it or move it to the vault (Phase 44 approval A10).

A destination-wide search confirmed **0** files named `.env` or
`browser-test-creds.txt` in the preservation set.

---

## 7. Missing or mismatched files (Task E.7)

- In-scope data directory: **none** (331/331 verified).
- Uploads: **none** (516/516 verified).
- Config, migrations, docs, logs: present as listed above; hashes recorded.
- Explicitly excluded and therefore not verified as preserved: `sce_hrms_core`
  (99 files) and `temp_recovery_db` (25 files) per the operator's scope decision.
- `mysqld.dmp` and `mysql_error.log` were copied byte-for-byte but **not opened or
  analysed** in this phase.

Because the whole-server copy was intentionally reduced to protect the HRMS boundary,
this preservation set is **complete for `sam_dev`, the MariaDB system schemas, and the
other SAM-relevant data**, but it is **not a whole-server copy**. Any future attempt to
start the server from this copy would additionally need the excluded HRMS schemas (not
provided here) — see Section 9.

---

## 8. Confirmation that originals were not modified

- No `mysqld.exe` process was running before, during, or after the copy.
- No MariaDB, backup, dump, restore, repair, or recovery command was executed.
- `innodb_force_recovery` was not read at runtime (server down) and not changed; the
  value in `my.ini` remains `1`.
- Nothing inside `C:\xampp\mysql\data` was written, renamed, moved, or deleted.
  Post-copy re-inspection: source still 455 files / 119,762,535 bytes; `ibdata1` still
  79,691,776 bytes (mtime 2026-11-03 17:34:47); `ibtmp1` and `ib_logfile0` still
  2026-11-05 08:53:16; `mysql_error.log`, `mysql.pid` and `mysqld.dmp` unchanged;
  `sce_hrms_core` still 99 files/6,085,440 bytes; `temp_recovery_db` still 25
  files/1,182,124 bytes; `sam_dev` still 55 files/3,756,709 bytes.
- The repository working tree was not modified by the copy; only this report was added
  under `docs/`.
- No credentials, hashes, tokens, cookies, or `.env` values were printed.

---

## 9. Preservation set summary

| Path | Files | Bytes |
|---|---:|---:|
| `datadir-cold\` | 331 | 112,494,971 |
| `app-evidence\` | 542 | 2,241,271 |
| `logs\` | 7 | 641,690 |
| `manifests\` | 8 | 363,562 |
| **Total** | **888** | **115,741,494 (110.38 MB)** |

Directory creation: 2026-11-05 09:08:05. Copy window: 09:08:11–09:08:14.

### Limitations

1. **Same physical drive.** The preservation set is on `C:`, the same disk as the
   source. It protects against a restart-induced change or accidental deletion inside
   `xampp\mysql\data`, but **not** against disk failure, ransomware, or machine loss.
2. **Post-crash state.** The copy captures the data directory as left by the
   2026-11-05 08:55:09 `mysqld.exe` crash. It is a preservation artefact, not a
   consistency-proof of InnoDB pages.
3. **Sensitive content.** Database pages and uploads contain employee, client, report,
   and credential-hash data. The folder must be access-restricted and ideally encrypted
   at rest. It inherits the user-profile ACL by default.
4. **Not restorable as-is.** A full server-level restore would also need the excluded
   HRMS schemas and the excluded `.env` secret. The SAM-only restore path is to recover
   `sam_dev` and the system schemas from the verified logical dumps described in
   Phase 44 Section 5, using the preserved data only as a fallback reference.
5. **Not a backup (L1–L4).** Per Phase 44 Section 6, this copy is at best a
   preservation artefact. It has not been started, imported, or application-tested.

---

## 10. Remaining operator approvals

| ID | Required decision | Owner | Status |
|---|---|---|---|
| A1 | Schedule maintenance window and name operator | Business + DB operator | Outstanding |
| A2 | Cold-copy approval | DB operator | **Satisfied for this phase** (operator approved scope and copy) |
| A3 | Approve single supervised MariaDB start (keep `innodb_force_recovery=1`) | DB operator | Outstanding |
| A4 | Approve read-only checks and per-table logical dumps | DB operator | Outstanding |
| A5 | Approve any `innodb_force_recovery` / `my.ini` change | DB operator (written) | Outstanding |
| A6 | Approve isolated restore instance and app smoke test | DB operator + business | Outstanding |
| A7 | Approve cleanup of disposable restore instance | DB operator | Outstanding |
| A8 | Approve off-machine encrypted copy, retention, and backup schedule | Business owner | **Outstanding — now urgent**, because the only preservation copy is on the same disk |
| A9 | Review/disable stray replication artefacts (`mysql-relay-bin-*`, `master-*`) | DB operator | Outstanding |
| A10 | Delete or vault `browser-test-creds.txt`; vault `.env` | Repo owner | Outstanding |
| A11 | Restrict ACL / encrypt the preservation folder at rest | DB operator | Outstanding |

---

## 11. Prohibited-claim statement

This phase does **not** establish any of the following:

- MariaDB is repaired.
- The database is healthy.
- A logical backup exists.
- A restore has passed.
- Production readiness has improved.

Phase 45 records a **verified cold preservation copy within an explicitly reduced
scope**. The database remains stopped, `innodb_force_recovery=1` remains in effect, and
the crash cause remains unexplained.
