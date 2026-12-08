-- Idempotent seed for SAM identity roles and permissions.

INSERT IGNORE INTO roles (role_key, display_name, description) VALUES
('sam_administrator', 'SAM Administrator', 'Full system administration'),
('hr', 'HR', 'Human resources and leave administration'),
('site_coordinator', 'Site Coordinator / Scheduler', 'Client, site, and schedule coordination'),
('auditor', 'Auditor', 'Field audit execution'),
('audit_manager', 'Audit Manager / Reviewer', 'Review and approval of audit work'),
('client', 'Client', 'Read-only client portal access');

INSERT IGNORE INTO permissions (permission_key, description) VALUES
('users.read', 'View user accounts'),
('users.manage', 'Create and manage user accounts'),
('roles.read', 'View roles and permissions'),
('roles.manage', 'Manage roles and permissions'),
('sessions.revoke', 'Revoke user sessions'),
('audit.read', 'View audit events'),
('system.configure', 'Configure system settings');

-- SAM Administrator receives every permission.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator';

-- HR permissions.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.permission_key IN ('users.read', 'users.manage', 'roles.read', 'audit.read')
WHERE r.role_key = 'hr';

-- Site Coordinator permissions.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.permission_key IN ('users.read')
WHERE r.role_key = 'site_coordinator';

-- Audit Manager permissions.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.permission_key IN ('audit.read')
WHERE r.role_key = 'audit_manager';
