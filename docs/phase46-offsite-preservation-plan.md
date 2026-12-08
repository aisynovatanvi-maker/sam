# SAM Phase 46 — Encrypted Off-Machine Preservation Plan

Status: **BLOCKED — no approved off-machine destination or encryption method available**
Date: 2026-11-05
Source set: `C:\Users\Bhuvan Malekar\SAM-preservation\phase45_20261105_090655`
Repository: `C:\xampp\htdocs\Site audit management`

> A plan is not an off-machine copy. No file was transferred, uploaded, or copied to
> any external, network, or cloud destination in this phase. MariaDB was not started,
> and the Phase 45 preservation set was not modified.

---

## 1. Executive summary

The machine has **one physical disk**. There is no attached external/removable storage,
no mapped network storage, and no organizationally approved cloud destination. The only
cloud client present is a **consumer OneDrive** account, which is not approved for
employee/client data and whose encryption/access controls have not been verified.
BitLocker status could not be read without administrator elevation.

Because the completion criteria cannot be met, Task 3 (execution) was **not performed**.
Section 6 lists exactly what is required to unblock it.

---

## 2. Destination inventory (Task 1, read-only)

### Host storage

| Item | Finding |
|---|---|
| Physical disks | 1 — `SAMSUNG MZVL4512HBLU-00BH1`, NVMe SSD, 476.94 GB, health OK |
| Partitions | Disk 0: System (0.1 GB), Reserved (0.02 GB), `C:` (475.96 GB), Recovery (0.87 GB) |
| Volumes | `C:` NTFS 475.96 GB, 251.02 GB free; second NTFS volume 0.87 GB, no drive letter |
| Removable drives | **None attached** (no DriveType 2 devices) |
| Off-disk possibility with current hardware | **None** — every partition is on the same physical disk |

### Network storage

| Item | Finding |
|---|---|
| Mapped drives (`Get-SmbMapping`, `net use`) | None |
| Named network shares in use | None |
| Network interfaces | Wi-Fi (`192.168.1.34`, gateway `192.168.1.200`), `ProTUN` VPN adapter (no default gateway) |
| Approved NAS / file server | Not identified in this environment; no credentials or share provided |
| Local SMB shares | Only default admin shares (`ADMIN$`, `C$`, `IPC$`) — these expose the **source** disk, not an off-machine destination |

### Cloud / sync

| Item | Finding |
|---|---|
| OneDrive | Consumer client installed and running; `OneDriveConsumer` path set, `OneDriveCommercial` empty |
| OneDrive folder | `C:\Users\Bhuvan Malekar\OneDrive` (reparse point) |
| Preservation set inside OneDrive? | **No** (`C:\Users\Bhuvan Malekar\SAM-preservation` is a sibling, not nested) |
| Other clients (Dropbox, Google Drive, iCloud, Mega, etc.) | None running |
| Approval for sensitive data | **None documented**; consumer cloud is not an approved destination |
| Encryption/access verification | Not established; vendor-managed at best, account is personal, no org retention/legal hold |

> Do not move the preservation set into OneDrive, Desktop, or Documents. Keep it at
> `C:\Users\Bhuvan Malekar\SAM-preservation` (or an approved encrypted volume) until an
> approved destination exists.

### Encryption status

| Item | Finding |
|---|---|
| BitLocker (system volume) | **Unverified** — `Get-BitLockerVolume` and `manage-bde -status` returned "Access denied"; requires administrator elevation |
| EFS | Not assessed; not an approved organizational method |
| Third-party encryption (VeraCrypt, 7-Zip AES, etc.) | Not installed/verified; installing software requires approval |
| Encryption of the Phase 45 set at rest | **Not in place** (inherits user-profile NTFS ACL only) |

### Governance

The repository has **no approved off-site, cloud, encryption, or retention decision**.
`docs/release-gates.md` RG-05 (retention/privacy) is `UNVERIFIED`;
`docs/phase12-decision-register.md` D-05 is `PENDING`; Phase 44 approvals A8
(off-machine encrypted copy) and A11 (ACL/encryption) are outstanding.

### Option assessment

| Option | Genuinely off source disk | Capacity | Encryption status | Access control | Approved for sensitive data | Verdict |
|---|---|---|---|---|---|---|
| External USB/SSD (BitLocker To Go or VeraCrypt) | Yes, once attached | Unknown | Not present; method not verified | Could be dedicated | No approval on record | **UNAVAILABLE** |
| Approved network share / NAS | Potentially | Unknown | Unknown | Unknown | No approval on record | **UNAVAILABLE** |
| Approved encrypted cloud (org account) | Yes | Unknown | Unknown | Org-managed | None configured | **UNAVAILABLE** |
| Consumer OneDrive | Yes (cloud) | Unknown | Vendor-managed, unverified | Personal account | **No** | **PROHIBITED for this data** |
| Local copy on `C:` | **No** — same physical disk | 251 GB | Unverified | User-profile ACL | N/A | Not off-machine |

---

## 3. Source baseline verification (Task 2 prerequisite)

Re-verified the Phase 45 set read-only against its own manifests before planning any
transfer:

| Set | Manifest | Expected | Missing | SHA-256 mismatched |
|---|---|---:|---:|---:|
| `datadir-cold` | `datadir-destination-sha256.csv` | 331 | 0 | 0 |
| `app-evidence` (incl. uploads) | `app-evidence-sha256.csv` | 542 | 0 | 0 |
| `logs` | `logs-sha256.csv` | 7 | 0 | 0 |
| `app-evidence\uploads` (subset re-check) | `uploads-destination-sha256.csv` | 516 | 0 | 0 |

- Total set: **888 files, 115,741,494 bytes**, unchanged.
- Excluded-secret check: **0** files named `.env` or `browser-test-creds.txt`.
- Manifest chain-of-custody hashes (unchanged):
  - `datadir-source-sha256.csv` and `datadir-destination-sha256.csv`:
    `625a8fa6f02e882ee8f0f99e5bef0cfb2fa4866e9929f7eef47ca2a1bae1a412`
  - `uploads-source-sha256.csv` and `uploads-destination-sha256.csv`:
    `f4ca9641171b12742e00071f1f66dfa4905755e9f109b2f174c282e25d09d364`
  - `app-evidence-sha256.csv`:
    `7f1b2295cd53802dfb240a151b2884effce161369a8150caab9a1bdcb6fbc787`
  - `logs-sha256.csv`:
    `602cbbfdbb075d63340bf876435f6ada667e9f034f596cb43a14f3b019a122bc`

Verification note: a first pass using PowerShell `Test-Path` reported 68 long-path
files as "missing" in `datadir-cold` (the `mysql-relay-bin-*` names exceed `MAX_PATH`).
Re-running with the .NET long-path API (`\\?\`) and `[System.IO.File]::Exists` returned
**0 missing, 0 mismatched**. The files are present and intact; the first result was a
tooling false positive, not data loss.

---

## 4. Transfer checklist (Task 2)

To be executed only after Section 6 approvals. Repeat the source verification
immediately before transfer.

### Pre-transfer

- [ ] Re-run source verification (Section 3) and record results in the transfer log.
- [ ] Confirm destination is **physically separate**: different disk model/serial from
      `SAMSUNG MZVL4512HBLU-00BH1` (record the destination serial/volume ID).
- [ ] Confirm destination capacity ≥ 1 GB free (set is 110.38 MB; allow headroom).
- [ ] Confirm destination is approved **in writing** for employee/client/report data.
- [ ] Confirm encryption is enabled and verified (volume encryption status, method,
      recovery key escrow, or an approved encrypted container).
- [ ] Confirm access control: dedicated folder, named owner, no `Everyone`/`Users`
      write access, offline media stored in a controlled location.
- [ ] Confirm transport method: direct-attached media in controlled custody, or an
      approved VPN/SFTP channel. **No consumer cloud, no email, no chat.**
- [ ] Confirm the transfer operator and chain-of-custody record.

### Copy

- [ ] Create a new timestamped destination directory — never overwrite an existing copy.
- [ ] Copy the **entire** set (`datadir-cold`, `app-evidence`, `logs`, `manifests`)
      with structure and timestamps:
      `robocopy "<source>" "<dest>" /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /XJ /NP /LOG:"<log>"`
      Do **not** use `/MIR`, `/PURGE`, or `/MOV`.
- [ ] Copy the manifest files first or last, and keep a second copy of the manifests
      outside the set.
- [ ] No filtering, no "cleanup", no re-compression that discards timestamps.

### Exclusions

- [ ] `.env` — never included; operator must back it up via the approved secret manager.
- [ ] `browser-test-creds.txt` — never included, never read; owner must delete/vault it.
- [ ] No HRMS data (`sce_hrms_core`, `temp_recovery_db` are not in this set).

### Verification at destination

- [ ] File count: 331 `datadir-cold` + 542 `app-evidence` + 7 `logs` + 8 `manifests`
      = **888** files.
- [ ] Byte total: **115,741,494**.
- [ ] SHA-256 per file matches the Phase 45 manifests (use a long-path-safe method).
- [ ] Manifest files themselves hash to the values in Section 3.
- [ ] Spot-check an unreadable/corrupt file test: verification must fail closed.
- [ ] Write the destination verification report next to the manifests.

### Retention and ownership

- [ ] Retention period, legal hold, and destruction procedure approved (A8/RG-05).
- [ ] At least two copies on separate media, one off-site; a copy that never leaves the
      building does not satisfy this phase.
- [ ] Owner: DB operator (custody/verification); business owner (classification,
      retention, approval). Record both in the change log.

---

## 5. Task 3 — Execution

**Not executed. Status: BLOCKED.**

Reasons, in order:

1. No destination is genuinely physically separate and available (single internal disk;
   no removable media; no mapped/approved network store).
2. Consumer OneDrive is present but is **not approved** for this data classification and
   its encryption/access controls are unverified.
3. No approved encryption method has been supplied or verified; BitLocker status cannot
   be read without elevation and no encrypted container exists.
4. No written authorization to transfer, and no retention/handling approval (A8/RG-05).

No copy, upload, or transfer occurred. No cloud provider was selected.

---

## 6. What is required to unblock

| ID | Required input | Provided by |
|---|---|---|
| B1 | Destination identity: media type, model, serial/volume ID, capacity — plus proof it is on a different physical device | Operator |
| B2 | Written approval that the destination is authorized for employee/client/report data | Business owner |
| B3 | Encryption method (e.g., BitLocker To Go on removable media, org-managed encrypted volume, or approved encrypted container) and proof it is active; recovery-key escrow location | DB operator / IT security |
| B4 | Access-control owner and ACL policy for the destination | DB operator |
| B5 | Transport method and chain-of-custody procedure | Operator |
| B6 | Retention period, legal-hold handling, and destruction procedure | Business/legal (A8, RG-05) |
| B7 | Explicit authorization to execute the copy in this phase or the next | Business owner |

Do not proceed on the basis of "it is accessible" — availability is not approval.

---

## 7. Remaining risks

1. **Single point of failure.** The only preservation copy is on the same NVMe disk as
   the source. Disk failure, theft, ransomware, or machine loss destroys both.
2. **Unverified encryption at rest.** The set contains database pages (including
   password hashes), employee/client data, and report evidence, protected only by the
   user-profile NTFS ACL.
3. **Consumer cloud exposure risk.** OneDrive is running on the same machine. Any move
   or copy of the set into the OneDrive tree would upload sensitive data to an
   unapproved service. Keep it out of synced folders.
4. **No retention decision.** RG-05/D-05 remain pending; there is no approved period or
   destruction procedure.
5. **Local admin shares (`C$`, `ADMIN$`) are enabled.** This is the default Windows
   configuration but increases exposure of the source disk on the network; review
   separately (do not change in this phase).
6. **No restore has been tested.** Off-machine preservation does not make the database
   restorable; Phase 44 Step 7 still applies.

---

## 8. Confirmation

- MariaDB was **not** started, stopped, restarted, or repaired; `mysqld` remains stopped.
- `C:\xampp\mysql\data` was **not** modified.
- The Phase 45 preservation set was **not** modified (re-verified: 888 files,
  115,741,494 bytes, 0 mismatches).
- The HRMS project and its databases were **not** accessed.
- No credentials, hashes, tokens, cookies, `.env` contents, or sensitive records were
  printed or copied.
- No file was transferred to any cloud, network, or external destination.
- Repository working-tree content was preserved; only this plan document was added.

## 9. Status statement

Off-machine preservation is **NOT achieved**. Phase 46 records a verified source
baseline, a destination inventory, and a transfer plan. The five completion criteria are
unmet:

| Criterion | Status |
|---|---|
| Physically separate destination | **FAIL** — not available |
| Approved for data classification | **FAIL** — no approval on record |
| Encryption and access controls verified | **FAIL** — unverified/absent |
| Complete set transferred | **FAIL** — no transfer authorized |
| Destination integrity checks | **FAIL** — nothing at destination |

The database remains stopped, `innodb_force_recovery=1` remains in effect, and no backup
or restore milestone has been achieved.
