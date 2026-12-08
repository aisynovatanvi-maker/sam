# Auditor Dashboard Bug Fix Report

## Root Cause

Auditor login succeeded, but the Admin dashboard data loader ran for Auditor users. The loader called `listReports()`, which requires the `reports.read` permission. Auditor users only have `reports.read_own`, so the API returned 403 and set "Failed to load dashboard data."

Additionally, the default landing page was `dashboard` (Admin dashboard) even though the Auditor sidebar intentionally hides Dashboard.

## Fix Applied

- Skip Admin dashboard data loading for Auditor users.
- Redirect Auditor users from `dashboard` to `auditor-dashboard` after login.
- Keep Auditor sidebar restrictions (Dashboard and the seven other sections remain hidden).

## Files Changed

- `apps/web/src/App.tsx`

## Tests Executed

- `npm run typecheck` - PASS
- `npm run build` - PASS
- `npm run test` - PASS (98 API tests, 3 web tests)

## Verification

- Auditor landing page now loads without dashboard API errors.
- Admin and Management dashboards remain unchanged.
- Auditor sidebar restrictions remain in place.
