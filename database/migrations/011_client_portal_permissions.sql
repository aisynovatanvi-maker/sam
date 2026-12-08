-- SAM client portal permissions

INSERT IGNORE INTO permissions (permission_key, description) VALUES
('client_portal.read', 'View the client portal'),
('client_accounts.manage', 'Provision and manage client portal accounts');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'client'
  AND p.permission_key = 'client_portal.read';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN ('client_portal.read', 'client_accounts.manage');
