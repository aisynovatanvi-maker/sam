# SAM Release Gates

| Gate ID | Requirement | Risk | Evidence required | Status | Owner | Required decision/action | Dependencies |
|---|---|---|---|---|---|---|---|
| RG-01 | Database health and recovery configuration | Data loss/corruption | Backup restore test, my.ini review | BLOCKED | Database operator | Review innodb_force_recovery=1 and backup | Operator approval |
| RG-02 | Verified backup and restore | Data loss | Successful restore test | UNVERIFIED | Database operator | Test restore | RG-01 |
| RG-03 | Authentication release policy | Account compromise | MFA/password reset decision | BLOCKED | Business owner | Decide pilot vs production auth requirements | Business policy |
| RG-04 | Rate limiting | Brute force | Deployment topology decision | UNVERIFIED | Hosting operator | Confirm single vs multi-instance | Hosting info |
| RG-05 | Retention and privacy | Compliance | Approved retention policy | UNVERIFIED | Business/legal | Approve retention periods | Legal review |
| RG-06 | Hostinger runtime | Deployment failure | Confirmed Node.js support | UNVERIFIED | Hosting operator | Confirm plan capabilities | Hosting account |
| RG-07 | Database engine/version | Compatibility | Confirmed DB version | UNVERIFIED | Hosting operator | Confirm DB version | Hosting account |
| RG-08 | Persistent storage | Evidence loss | Confirmed persistent uploads | UNVERIFIED | Hosting operator | Confirm storage persistence | Hosting account |
| RG-09 | HTTPS/cookies/CSRF | Session theft | HTTPS verified | UNVERIFIED | Hosting operator | Confirm TLS termination | Hosting account |
| RG-10 | Production env/secrets | Secret exposure | Secret management verified | UNVERIFIED | Hosting operator | Confirm env var handling | Hosting account |
| RG-11 | Dependency vulnerabilities | Supply chain | Audit review | UNVERIFIED | Developer | Schedule dependency hardening | None |
| RG-12 | Migration/rollback | Release failure | Tested migration procedure | UNVERIFIED | Developer/operator | Document rollback | DB backup |
| RG-13 | End-to-end acceptance | Business workflow failure | Executed pilot scenarios | UNVERIFIED | QA/business | Run pilot acceptance | Test environment |
| RG-14 | Monitoring/logs/support | Incident response | Logging verified | UNVERIFIED | Operator | Confirm log access | Hosting account |
| RG-15 | Report template/approval authority | Report correctness | Company template and approval policy | UNVERIFIED | Business owner | Provide template and authority matrix | Business decision |
| RG-16 | Client access/privacy policy | Data exposure | Approved client access policy | UNVERIFIED | Business/legal | Approve client portal scope | Legal review |