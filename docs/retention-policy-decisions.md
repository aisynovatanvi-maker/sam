# SAM Retention and Privacy Decisions

## Current behavior
- No automated deletion is implemented.
- Issued reports and audit history are preserved.
- Evidence files are stored on the server filesystem.
- Backups are operator-dependent.

## Data categories
| Category | Storage | Access | Retention decision required | Deletion implications | Backup implications | Suggested options |
|---|---|---|---|---|---|---|
| Employee profiles | MySQL | HR/Admin | Retention period | Affects HR and audit history | Backup before any deletion | Policy-defined retention |
| Leave records | MySQL | HR/Admin | Retention period | Affects leave history | Backup before deletion | Policy-defined retention |
| Check-in selfies | File storage | Assigned auditor/Admin | Retention/legal hold | Evidence integrity | Backup required | Policy-defined retention |
| GPS coordinates | MySQL | Assigned auditor/Admin | Privacy policy | Audit trail | Backup required | Policy-defined retention |
| Inspection evidence | File storage | Authorized roles | Retention/legal hold | Evidence integrity | Backup required | Policy-defined retention |
| Issued reports/revisions | File storage + DB | Authorized roles | Retention/legal hold | Historical reporting | Backup required | Preserve issued history |
| Audit/auth events | MySQL | Admin | Audit retention | Compliance | Backup required | Policy-defined retention |
| Backups | Operator storage | Operator | Backup retention | Recovery | Restore testing | Verified backup policy |

## Required approvals
- Legal/privacy review for selfies, GPS and employee data.
- Business approval for retention periods.
- Operator confirmation of backup and legal-hold processes.