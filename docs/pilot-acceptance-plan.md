# SAM Controlled Pilot Acceptance Plan

## Test accounts
- Administrator (provisioned securely, no hard-coded credentials)
- HR user
- Site Coordinator
- Auditor
- Audit Manager/Reviewer
- Client user linked to a test client

## Scenarios
1. Administrator provisioning and login.
2. Employee and auditor setup.
3. Leave submission, approval and scheduling conflict prevention.
4. Client and site creation.
5. Auditor assignment and visit lifecycle.
6. Check-in evidence and optional GPS handling.
7. Inspection records, findings and corrective actions.
8. Review, approval, report issuance and revision history.
9. Client account provisioning and tenant isolation.
10. Unauthorized direct API access and download attempts.
11. Audit trail and historical record preservation.
12. Database backup and restore evidence.
13. Error handling and recovery from interrupted operations.
14. Desktop and mobile usability.

Each scenario must record preconditions, steps, expected outcome, evidence, responsible tester and pass/fail/block status. No scenario is marked passed until actually executed.