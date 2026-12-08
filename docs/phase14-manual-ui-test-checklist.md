# SAM Manual UI Test Checklist

## Preconditions
- Start XAMPP MariaDB manually.
- Ensure `.env` is configured with the SAM database.
- Start API: `npm run dev -w apps/api`
- Start Web: `npm run dev -w apps/web`
- Browser URL: http://localhost:5173
- API URL: http://localhost:4000

## Test accounts
- Administrator
- HR
- Site Coordinator
- Auditor
- Audit Manager
- Client (linked to a test client)

Do not use real credentials in documentation.

## Scenarios
1. Login as Administrator; verify dashboard and sign-out.
2. Create a client and site; verify list and search.
3. Create an employee and link to an auditor user.
4. Submit leave and approve as HR.
5. Assign auditor to site and schedule a visit.
6. Log in as auditor; check in with photo; verify status.
7. Create inspection, finding and corrective action.
8. Generate report, submit, approve, issue; download Word/PDF.
9. Create client user; log in; verify only own sites and issued reports.
10. Attempt direct API access to another client's report; expect 403/404.
11. Verify audit events and historical records.

## Frontend vs backend failure
- If the UI shows an error but the API returns 200, inspect browser console and network.
- If the API returns 4xx/5xx, the issue is backend or authorization.
- If no network request is made, the issue is frontend.

## Not yet testable
- MFA and password reset (not implemented).
- Client report download UI (API exists, frontend minimal).
- Scheduling creation UI (API exists, frontend read-only).