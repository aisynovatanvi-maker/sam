-- Grant finding management to auditors for inspection work.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.permission_key = 'findings.manage'
WHERE r.role_key = 'auditor';
