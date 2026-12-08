-- Grant report correction permission to audit managers.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.permission_key = 'reports.correct'
WHERE r.role_key = 'audit_manager';
