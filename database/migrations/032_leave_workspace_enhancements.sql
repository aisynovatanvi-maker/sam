-- SAM leave management V2 indexes and approval permissions

ALTER TABLE leave_requests
  ADD INDEX IF NOT EXISTS idx_leave_employee_status_dates (employee_id, status, start_date, end_date);

ALTER TABLE employee_availability
  ADD INDEX IF NOT EXISTS idx_availability_employee_status_dates (employee_id, availability_status, available_from, available_to);

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('leave.read_self', 'leave.create')
WHERE r.role_key = 'hr';
