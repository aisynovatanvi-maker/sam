# SAM Phase 44 — Database Recovery Maintenance Preparation

Status: **PREPARATION ONLY — NO CHANGES MADE**
Prepared: 2026-11-05
Database: `sam_dev` (MariaDB 10.4.32, XAMPP build)
Config: `C:\xampp\mysql\bin\my.ini`
Repository: `C:\xampp\htdocs\Site audit management`

This document is an operator-facing runbook. It authorises nothing on its own. Every
action below that touches the live MariaDB instance, configuration, or data requires
the explicit approval listed in Section 9.

---

## 1. Executive summary

The SAM database is **not running** at the time of writing. It has been stopped since
**2026-11-05 08:55:09**, when `mysqld.exe` terminated with a Windows Application Error
(exception `0xc0000005`) during the Phase 42 `mysqldump` attempt. The client-visible
symptom was `Lost connection to MySQL server during query`.

There is still **no verified backup** and **no successful isolated restore**. The live
`sam_dev` data directory has not been modified, repaired, or re-initialised, and
`innodb_force_recovery=1` is still declared in `my.ini`.

Because the server is currently stopped, the single most valuable operator action —
before any restart — is to preserve a **cold filesystem copy of the data directory**.
The next start will attempt InnoDB crash recovery and may write to the data files.

Do not start the server casually. Follow Section 5 in order.

---

## 2. Current state (evidence-backed)

| Item | Value | Source / confidence |
|---|---|---|
| MariaDB version | 10.4.32-MariaDB (Win64) | `SELECT VERSION()` during Phase 41; `mysqldump --version` still reports 10.4.32 |
| MariaDB process | **Not running** | No `mysqld.exe` process; nothing listening on TCP 3306 |
| SAM API (`:4000`) | Not responding | `GET /api/health` connection refused at preparation time |
| SAM web (`:5173`) | Not responding | Connection refused at preparation time |
| Windows service | **Not installed** | `Get-Service` returns no MySQL/MariaDB service; XAMPP-managed process only |
| XAMPP autostart for MySQL | Disabled (`MySQL=0`) | `C:\xampp\xampp-control.ini` |
| Last successful startup | 2026-11-05 08:53:15 ("ready for connections", port 3306) | `C:\xampp\mysql\data\mysql_error.log` |
| Termination | 2026-11-05 08:55:09 — Application Error 1000, `mysqld.exe` 10.4.32.0, exception `0xc0000005`, faulting module `unknown`, offset `0x0` | Windows Application event log |
| Crash report | 2026-11-05 08:55:13 — WER event 1001, event name `BEX64`, bucket `1924607100467116074`, report id `125e44c8-3096-425f-8f00-10db72241c7d` | Windows Application event log |
| Crash dump retained | No minidump in WER archive; only `Report.wer` (≈50 KB) | `C:\ProgramData\Microsoft\Windows\WER\ReportArchive\AppCrash_mysqld.exe_...` |
| Clean shutdown entry | None observed in `mysql_error.log` after the 08:53:15 startup | Log tail |
| `innodb_force_recovery` declared | `1` at `my.ini` line 29 (`[mysqld]`) | Config file |
| Effective runtime value | **Not re-readable now** (server down). Last logged value: "!!! innodb_force_recovery is set to 1 !!!" at 08:53:10 and 08:53:14 | Error log |
| `sam_dev` table count | 27 (last verified while running, Phase 41/43) | `information_schema` |
| `sam_dev` size | 2.11 MB (last verified while running) | `information_schema` |
| Migrations | 15 applied, 0 pending (last verified while running); 15 `.sql` files on disk | `schema_migrations` + `database/migrations/` |
| `CHECK TABLE` | All 27 tables `OK` (Phase 41, while running) | `CHECK TABLE` output |
| `SHOW ENGINE INNODB STATUS` | Unavailable — `sam_dev` account lacks `PROCESS` | Phase 41 attempt |
| Disk free on `C:` | ≈251.12 GB free of ≈476 GB | `Get-PSDrive C` |
| Data directory | `C:\xampp\mysql\data` (76 MB `ibdata1`, 2×5 MB `ib_logfile*`, 12 MB `ibtmp1`) | Directory listing |
| Uploaded evidence/report files | 516 files, ≈2.1 MB total under `apps/api/uploads` (reports 372 files ≈2105.8 KB; evidence 144 files ≈1 KB) | File count |
| Existing SQL/dump backups | **None found** in the repository (excluding migrations) or previously searched backup locations | Inventory (Phase 41 + Phase 44) |
| Replication artifacts | 128 `mysql-relay-bin-*` files (0.23 MB) plus 9 malformed `master-*` / `relay-log-*` info artifacts in the data dir | Directory listing |
| Credential-hygiene issue | `browser-test-creds.txt` exists untracked in the repository root (contents not read) | `git status` |

### Notes on the error-log tail

The last log lines are from the 08:53:14–08:53:15 startup and end at
`Server socket created on IP: '::'`. The subsequent successful queries used in Phase 41
confirm the server did accept connections. There is **no** shutdown line after that,
consistent with an abrupt process termination. The Windows Application Error event at
08:55:09 is the direct evidence of the termination; the log alone would not show it.

The Windows event log also contains repeated malformed replication messages
(`Slave I/O: Fatal error: Invalid (empty) username...`, relay-log parse failures) that
are unrelated to SAM but indicate a pre-existing, misconfigured replication setup. See
Section 10.

---

## 3. Confirmed facts vs unknowns

### Confirmed

1. `mysqld.exe` crashed at 2026-11-05 08:55:09 with `0xc0000005` during the Phase 42 dump.
2. The database has not been restarted since the crash.
3. `innodb_force_recovery=1` is still declared in `my.ini`; it has not been changed.
4. All 27 SAM tables passed `CHECK TABLE` before the crash.
5. No verified backup exists; no restore test has ever succeeded.
6. There is ample free disk space (≈251 GB) for cold copies and dumps.
7. No destructive operation, repair, restore, or configuration edit has been performed.

### Unknown / not established

1. Whether the crash is reproducible, and whether it is triggered specifically by
   `mysqldump` of a particular table.
2. Whether the crashed data directory is internally consistent; only a restore test can
   establish that.
3. Why `innodb_force_recovery=1` was originally enabled — no incident record has been
   found. It has been present since at least 2026-11-02 (first log occurrence in the
   current log file).
4. Whether the malformed replication artifacts affect startup or shutdown.
5. Whether the `sam_dev` account still has the privileges needed for a full dump
   (`PROCESS`, `RELOAD`, `LOCK TABLES` were not required/used in Phase 42, but
   `SHOW ENGINE INNODB STATUS` already fails).
6. Whether any external process (backup agent, antivirus, XAMPP control) stopped or
   affected `mysqld.exe`; the Windows event log shows a fault, not a clean stop.

---

## 4. Phase 42 failure analysis (updated)

| Question | Answer |
|---|---|
| Where did it fail? | After the dump had emitted the structure for `account_activation_tokens`; the client reported `Lost connection ... during query`. |
| Did the server keep running? | **No.** `mysqld.exe` crashed at 08:55:09 (Application Error 1000). |
| Does the error identify a table? | No. The dump failed while reading table metadata; the event log identifies the process, not a table. |
| Timeout / disconnect / storage? | Not a timeout and not storage exhaustion: 251 GB free. The evidence is a native access-violation crash (`0xc0000005`). |
| Was the partial file kept? | No. The partial dump was deleted in Phase 42; only this report remains. |
| Is the server up now? | No. |

**Interpretation:** the Phase 42 dump did not merely lose a connection — it coincided
with a server crash. Re-running the same dump against the same state is likely to
reproduce the crash and must not be attempted until the data directory has been
preserved and the operator has approved a maintenance window.

---

## 5. Maintenance-window plan

Quick checklist for the window (details in the steps below):

- [ ] A1 approved; window, operator, and business owner named.
- [ ] `mysqld.exe` confirmed stopped; no listener on 3306.
- [ ] A2 approved; crashed data directory copied to an external location **before** any start.
- [ ] SHA-256 manifest created and verified against source sizes/counts.
- [ ] Uploads (516 files), migrations (15 files), and config evidence copied.
- [ ] A3 approved; server started once, still `innodb_force_recovery=1`; startup log captured.
- [ ] A4 approved; read-only health checks pass; `CHECK TABLE` OK for 27 tables.
- [ ] Per-table logical dumps complete with exit code 0 and checksums (no `--force`).
- [ ] A6 approved; isolated instance on its own datadir/port (3308) initialised.
- [ ] Restore into `sam_restore_test_<timestamp>` passes all Section 7 checks.
- [ ] Application smoke test (L4) passes against the restored copy.
- [ ] A5 decision recorded for `innodb_force_recovery`; fresh backup taken first.
- [ ] A7 cleanup approved before destroying the test instance.
- [ ] Change log closed out with every artefact path, checksum, and exit code.

Each step names its approval gate. Steps marked **[O]** are operator-only.

### Step 0 — Freeze and confirm ownership (approval A1)

- Confirm the database operator and business owner for the window.
- Confirm no application writes are expected. (The API is currently not serving.)
- Record the start time and the operator identity in the change log.
- Confirm `mysqld.exe` is not running (`Get-Process mysqld`; nothing on port 3306).
- Do **not** start XAMPP or the MySQL module.

### Step 1 — Preserve the crashed data directory (approval A2) **[O]**

This is the highest-value action and must happen **before** any restart.

- Destination: outside `C:\xampp\mysql\data`, e.g.
  `D:\SAM-recovery\2026-11-05\datadir-cold\` (or another volume with ≥5 GB free).
- Copy method: `robocopy "C:\xampp\mysql\data" "<dest>" /E /COPY:DAT /R:1 /W:1 /XJ`
  (no `/MIR`, no `/PURGE`, never point the destination at the source).
- Also copy, as configuration evidence only (no secrets):
  - `C:\xampp\mysql\bin\my.ini`
  - the tail of `C:\xampp\mysql\data\mysql_error.log`
  - the Windows Application events quoted in Section 2
- Verify:
  - file count copied equals file count in source (excluding files locked by the OS);
  - `ibdata1` size matches (76 MB);
  - `SHA-256` manifest produced for every copied file;
  - manifest itself stored with the copy and in the change log.
- Treat the cold copy as a **preservation artifact**, not a proven backup. It captures
  the post-crash state and may contain inconsistent pages.

> Starting the server before Step 1 completes will attempt crash recovery and may
> modify `ibdata1`/`ib_logfile*`, destroying the ability to preserve the pre-restart
> state.

### Step 2 — Preserve application-side artefacts (approval A2)

- Copy `apps/api/uploads` (516 files, ≈2.1 MB) to the recovery destination.
- Copy `database/migrations` (15 files) and record the repository commit/working-tree
  state. The repository is currently uncommitted; do **not** commit as part of this
  procedure.
- Copy configuration **key names only** into the change log; store secrets in the
  operator's secret manager, never in the recovery folder or shell history.
- Note: `browser-test-creds.txt` exists in the repo root. Do not copy it into the
  recovery set; recommend the operator delete or vault it separately.

### Step 3 — Start the server under supervision (approval A3) **[O]**

- Start only the MySQL module from XAMPP control (or `mysqld --defaults-file=C:\xampp\mysql\bin\my.ini`).
- Keep `innodb_force_recovery=1` unchanged for this start.
- Capture:
  - the new `mysql_error.log` section (startup, crash recovery, any warnings);
  - whether "ready for connections" appears;
  - whether the malformed replication threads start again.
- If startup fails, **stop** and escalate (Section 8). Do not raise
  `innodb_force_recovery` without a separate written approval (A5).

### Step 4 — Read-only health checks (approval A4)

Use the least-privileged account that can perform each check, and pass the host and
port explicitly (`-h 127.0.0.1 -P 3306`) to avoid the `[client] port=3307` mismatch
described in Section 10.

```sql
SELECT VERSION(), @@innodb_force_recovery, @@datadir;
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='sam_dev';
SELECT table_name, engine, table_rows
  FROM information_schema.tables WHERE table_schema='sam_dev' ORDER BY table_name;
CHECK TABLE sam_dev.<each of the 27 tables>;
SELECT COUNT(*) FROM sam_dev.schema_migrations;
```

- `SHOW ENGINE INNODB STATUS` requires the `PROCESS` privilege. If the application
  account does not have it, a DBA account must run it; do not grant `PROCESS` to the
  application account for this test.
- Record all output (redact any credentials; results contain no secrets).
- Do not run `CHECKSUM TABLE ... EXTENDED`, `OPTIMIZE`, `REPAIR`, `ALTER`, or any
  write against `sam_dev`.

### Step 5 — Logical dump, per table (approval A4)

Avoid a single all-or-nothing dump first. Dump each table separately so a failing
table cannot destroy the whole artifact.

- Use a defaults-extra-file with restrictive ACLs for credentials; **never** pass a
  password on the command line.
- Always pass `--host=127.0.0.1 --port=3306` explicitly.
- Suggested options:
  `--single-transaction --quick --skip-lock-tables --routines --triggers --events --hex-blob --default-character-set=utf8mb4`
- Write to `--result-file` inside the recovery destination; never overwrite an
  existing file (use a fresh timestamped directory per attempt).
- Do not use `--force`: it hides per-table failures and produces an incomplete backup
  that looks complete.
- After each table, record exit code, file size, and SHA-256.
- If `mysqld` crashes again: stop immediately, preserve the new data-directory state
  and the new log section, and escalate. Do not loop the dump.

### Step 6 — Verify the dump (approval A4)

Structural checks only; this does not prove restorability.

- Every file non-zero and of plausible size.
- `CREATE TABLE` present for all 27 tables; `INSERT` counts plausible.
- No `ERROR`/`mysqldump: Couldn't execute` lines in the capture.
- SHA-256 recorded for each file and for the concatenated artifact.
- Grep the dump for the 27 expected table names; compare with the source list.
- Optionally compare `SHOW CREATE TABLE` output hashed for each table.

### Step 7 — Isolated restore test (approval A6) **[O]**

Never restore into `sam_dev`.

- Provision a **separate** MariaDB instance that shares no data directory, config file,
  port, or socket with the live one:
  - own datadir (e.g. `D:\SAM-recovery\restore-<timestamp>\data`);
  - its own config file (`--defaults-file`) with `port=3308`, no binlog, no replication;
  - initialised fresh (`mysql_install_db` / `mariadb-install-db`);
  - a dedicated temporary test account with a strong password stored in the operator's
    secret manager.
- Do **not** use `--skip-grant-tables`; it is unnecessary and weakens the test instance.
- Create `sam_restore_test_<timestamp>` and import the dumps there.
- Compare against the recorded pre-restore metrics:
  - table count = 27;
  - table-name diff = none;
  - `CHECK TABLE` = OK for all 27;
  - foreign-key count matches;
  - `schema_migrations` = 15 rows;
  - row counts for representative tables (`users`, `employees`, `clients`, `sites`,
    `site_visits`, `evidence_files`, `inspections`, `reports`, `report_revisions`,
    `audit_events`) match within the expected write-freeze window;
  - schema-only dump SHA-256 matches the source instance.
- Record which tables, if any, failed and why.

### Step 8 — Application smoke test against the restored copy (approval A6)

- Run the API against the restored database **by name and port override** (e.g.
  `DB_NAME=sam_restore_test_<timestamp>`, `DB_PORT=3308`, alternate API port 4001) and
  a copy of `apps/api/uploads`.
- Verify: health endpoint, sign-in with a disposable test account, read-only lists
  (employees/clients/sites), and one report download for a disposable test record.
- Do not write production data into the restored copy; if a write test is required,
  use a disposable employee/report created for that purpose.
- Stop the test instance afterwards; keep artefacts until cleanup is approved (A7).

### Step 9 — Decide on recovery mode (approval A5) **[O]**

Only after a verified backup and a successful isolated restore:

1. Review startup/InnoDB logs with the crash evidence.
2. Agree the target `innodb_force_recovery` value and the sequence to get there
   (typically 1 → 0 in a planned step, never skipped blindly).
3. Take a fresh backup immediately before the config change.
4. Change `my.ini` only in the maintenance window, record the exact edit, restart once,
   and re-run Step 4 checks.
5. If the instance fails to start or reports corruption, revert the setting and restore
   from the verified backup — not from the crashed directory.

---

## 6. Backup verification levels (do not conflate)

| Level | Meaning | Evidence |
|---|---|---|
| L1 — Exists | A file or directory copy is present | Path, timestamp, size |
| L2 — Integrity checked | Non-zero, readable, checksum matches the manifest, expected object list present | SHA-256, table-name diff, dump header/trailer |
| L3 — Restored | Imported into an isolated database without error | Restore log, table count, `CHECK TABLE` |
| L4 — Application-verified | SAM API operates against the restored data | Health check, sign-in, read-only lists, report download |

Phase 41/42 achieved **none** of L1–L4 for the live data. Phase 44 adds only the
*procedure*. A backup may be called "ready" only at L4.

### Backup requirements checklist

- [ ] Approved method (cold copy and/or logical dump) recorded.
- [ ] Command and exit status recorded (exit code 0; client and server logs captured).
- [ ] Artifact is non-zero and of plausible size.
- [ ] SHA-256 recorded for every file and for the aggregate.
- [ ] Stored outside `C:\xampp\mysql\data` and outside the repository working tree.
- [ ] No credentials in logs, shell history, process arguments, or file names.
- [ ] Destination ACL restricts access to the operator/service account.
- [ ] Retention: at least one copy off this machine (business decision, Section 9).

---

## 7. Restore verification checklist

- [ ] Target is a disposable database with a unique name (never `sam_dev`).
- [ ] Target instance uses its own datadir, config, port, and socket.
- [ ] Source (`sam_dev`) is not connected to, written to, or dropped during the test.
- [ ] Table count and table-name diff match the source (27).
- [ ] `CHECK TABLE` passes for all restored tables.
- [ ] Foreign-key and index counts match.
- [ ] `schema_migrations` row count matches (15).
- [ ] Representative row counts match, with no sensitive rows printed.
- [ ] Restore log and command output retained.
- [ ] Application smoke test (L4) recorded, if performed.
- [ ] Cleanup of the test instance/database only after approval A7.

---

## 8. Rollback and stop conditions

**Stop immediately and escalate if any of the following occur:**

1. `mysqld` fails to start, crashes again, or logs new InnoDB corruption messages.
2. A dump exits non-zero, is suspiciously small, or contains error lines.
3. The restore target name is ambiguous or resolution is not provably isolated.
4. Any command would touch `sam_dev` during the restore test.
5. Evidence files or migration files are missing from the backup set.
6. Disk space drops below the size of the largest planned copy plus 10%.
7. Any step would require weakening authentication or granting excess privileges.
8. Any operator is unsure which instance a command targets.

**Rollback rules:**

- Configuration changes: revert the exact recorded `my.ini` line, restart once, and
  verify with Step 4 checks.
- Restored test instance: destroy only the disposable instance/directory approved in
  A7; never "roll back" by copying test data over `sam_dev`.
- Crashed live instance: if it cannot be validated, the recovery path is
  restore-from-verified-backup into a clean data directory, not in-place repair
  without a backup.
- Preserve all logs and artefacts from a failed attempt before retrying.

---

## 9. Approvals required

| ID | Decision | Owner | Blocking |
|---|---|---|---|
| A1 | Schedule the maintenance window and name the operator | Business owner + DB operator | Yes |
| A2 | Approve cold copy of the crashed data directory and uploads | DB operator | Yes |
| A3 | Approve starting MariaDB once, still with `innodb_force_recovery=1` | DB operator | Yes |
| A4 | Approve read-only health checks and per-table logical dumps | DB operator | Yes |
| A5 | Approve any change to `innodb_force_recovery` / `my.ini` | DB operator (written) | Yes (Step 9 only) |
| A6 | Approve isolated restore instance and application smoke test | DB operator + business owner | Yes |
| A7 | Approve cleanup of the disposable restore instance | DB operator | No (post-test) |
| A8 | Decide backup retention, off-machine copy, and schedule | Business owner | Yes for production |
| A9 | Decide whether to repair/disable the stray replication configuration | DB operator | No (separate change) |
| A10 | Decide handling of `browser-test-creds.txt` | Repo owner | Yes (hygiene) |

Backup frequency recommendation (needs A8): nightly logical dump with SHA-256 and
7–30 day retention, plus a weekly cold copy of the data directory and uploads; at
least one copy off-machine. Target RPO 24 h, RTO 4 h — **proposal only, not agreed**.

---

## 10. Configuration and operational risks observed

1. **`innodb_force_recovery=1`** — allows startup despite some InnoDB issues, can block
   or mask normal operation, and is not a permanent setting. Must be resolved under A5.
2. **Client/server port mismatch** — `my.ini` sets `port=3307` in `[client]` and
   `port=3306` in `[mysqld]`. Any tool that reads this config but does not pass
   `-P 3306` may connect to the wrong port or fail confusingly. Always pass the host
   and port explicitly, or use a dedicated client config.
3. **No Windows service / autostart disabled** — MariaDB is a manual XAMPP process.
   There is no automatic restart or service monitoring; a crash (as on 2026-11-05) is
   only visible in logs/events.
4. **Stray replication artefacts** — 128 `mysql-relay-bin-*` files and malformed
   `master-*` / `relay-log-*` info files derived from error-log text. The error log
   shows replication threads starting with invalid master names. This is not a SAM
   feature and should be reviewed separately (A9). Do not delete while diagnosing.
5. **`mysqld.exe` native crash** — `0xc0000005` with unknown faulting module. No minidump
   was retained. If it recurs, enabling WER local dump collection (operator change) may
   be needed for vendor-level diagnosis.
6. **Uploads inside the repo** — `apps/api/uploads` is runtime data inside the working
   tree. It must be in every backup set and excluded from deployment overwrites.
7. **Secrets hygiene** — `browser-test-creds.txt` in the repo root is untracked but
   present. Its contents were not read. It should be removed or vaulted (A10).
8. **Uncommitted repository** — all SAM work is uncommitted on `master`. A backup of
   code is not a substitute for database backup, and vice versa. Record the working-tree
   state with the backup.

---

## 11. Change log / confirmation

- No MariaDB configuration was edited.
- No service was stopped, started, or restarted.
- No `innodb_force_recovery` change was made.
- No backup or dump was retried.
- No restore, repair, upgrade, drop, truncate, or schema change was performed.
- No application code, migration, or database schema was modified.
- No credentials, hashes, tokens, cookies, or `.env` values were printed or copied into
  this document.

### Remaining blockers to production readiness

- MariaDB crashed during backup and is currently down (root cause unconfirmed).
- `innodb_force_recovery=1` remains in effect.
- No verified backup (L4) exists.
- No isolated restore has succeeded.
- No monitoring/alerting for the database process.
- Retention, off-machine storage, and backup schedule are undecided.
- Crash-dump collection is not configured.

**Operational readiness is unchanged by this document.** Writing a plan is not the same
as executing or verifying it.
