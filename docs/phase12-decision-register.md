# SAM Phase 12 Decision Register

| Decision ID | Topic | Why it matters | Options | Recommendation | Owner | Evidence required | Status |
|---|---|---|---|---|---|---|---|
| D-01 | MFA for controlled pilot | Account security | Required before pilot / Deferred | Follow business security policy | Business owner | Security policy approval | PENDING |
| D-02 | Password reset/recovery | User support and security | Implement now / Defer | Implement only after email capability is confirmed | Business owner | Email service decision | PENDING |
| D-03 | Session revocation after password change | Prevent stale sessions | Immediate revoke all / Keep existing | Revoke all on password change | Security owner | Policy approval | PENDING |
| D-04 | In-memory rate limiter | Abuse prevention | Accept single-process / Add shared store | Accept for single-process pilot | Hosting operator | Deployment topology | PENDING |
| D-05 | Retention and privacy | Compliance | Policy-defined periods | Business/legal approval required | Business/legal owner | Approved retention policy | PENDING |
| D-06 | Report approval authority | Report integrity | Defined role matrix | Use existing RBAC roles | Business owner | Authority matrix | PENDING |
| D-07 | Company report template | Report presentation | Provide template / Use provisional | Provide company template | Business owner | Template file | PENDING |
| D-08 | Client access scope | Tenant isolation | Current issued-report access / Expanded portal | Current scope | Business owner | Client access policy | PENDING |
| D-09 | Pilot scope and participants | Acceptance | Defined pilot group | Restricted internal pilot | Business owner | Pilot charter | PENDING |
| D-10 | Incident contact | Operational support | Named contact | Assign operations owner | Operations owner | Contact list | PENDING |