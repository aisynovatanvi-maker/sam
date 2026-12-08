# SAM Phase 14 Business Workflow Matrix

| Workflow | Frontend route | API endpoint | Required permission | DB entities | Test method | Result | Evidence | Defect/next action |
|---|---|---|---|---|---|---|---|---|
| Client creation | /api/clients UI | POST /api/clients | clients.manage | clients | Integration | PASS | clients.integration.test.ts | None |
| Site creation | /api/sites UI | POST /api/sites | sites.manage | sites, clients | Integration | PASS | clients.integration.test.ts | None |
| Employee creation | /api/employees UI | POST /api/employees | employees.manage | employees, users | Integration | PASS | employees.integration.test.ts | None |
| Employee login provisioning | /api/auth/login | POST /api/auth/login | none | users, user_roles | Integration | PARTIAL | auth.integration.test.ts | Employee and user are separate entities; provisioning is manual/CLI, not automatic |
| Employee/site assignment | /api/assignments UI | POST /api/assignments | site_assignments.manage | site_assignments, employees, sites | Integration | PASS | scheduling.integration.test.ts | None |
| Visit scheduling | /api/visits UI | POST /api/visits | site_visits.manage | site_visits | Integration | PASS | scheduling.integration.test.ts | None |
| Auditor check-in | /api/visits/:id/check-in | POST /api/visits/:id/check-in | visits.checkin | checkin_events, evidence_files | Integration | PASS | checkin.integration.test.ts | None |
| Evidence download | /api/evidence/:id | GET /api/evidence/:id | evidence.read/read_own | evidence_files | Integration | PASS | checkin.integration.test.ts | None |
| Inspection creation | /api/inspections UI | POST /api/inspections | inspections.create | inspections | Integration | PASS | inspections.integration.test.ts | None |
| Finding creation | /api/inspections/:id/findings | POST /api/inspections/:id/findings | findings.manage | findings | Integration | PASS | inspections.integration.test.ts | None |
| Corrective action | /api/findings/:id/actions | POST /api/findings/:id/actions | corrective_actions.manage | corrective_actions | Integration | PASS | inspections.integration.test.ts | None |
| Report generation | /api/reports UI | POST /api/reports | reports.create | reports, report_revisions | Integration | PASS | reports.integration.test.ts | None |
| Report review/approve/issue | /api/reports | POST /api/reports/revisions/:id/* | reports.review/approve/issue | report_revisions | Integration | PASS | reports.integration.test.ts | None |
| Client portal | /api/portal/* | GET /api/portal/* | client_portal.read | users.client_id, clients, sites, reports | Integration | PASS | portal.integration.test.ts | None |
| Leave request | /api/leave | POST /api/leave | leave.create | leave_requests | Integration | PASS | employees.integration.test.ts | None |
| Leave approval | /api/leave/:id/decide | POST /api/leave/:id/decide | leave.decide | leave_requests | Integration | PASS | employees.integration.test.ts | None |