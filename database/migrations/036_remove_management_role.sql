-- Remove obsolete Management role and its access (forward-only).
-- Admin (sam_administrator) already receives every permission, so no capability is lost.
-- Existing management-role users are reassigned to sam_administrator where applicable.

-- Reassign any users currently holding the management role to sam_administrator.
INSERT IGNORE INTO user_roles (user_id, role_id)
SELECT ur.user_id, r_admin.id
FROM user_roles ur
JOIN roles r_mgmt ON r_mgmt.id = ur.role_id AND r_mgmt.role_key = 'management'
CROSS JOIN roles r_admin
WHERE r_admin.role_key = 'sam_administrator';

-- Remove role_permissions for management.
DELETE rp FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id
WHERE r.role_key = 'management';

-- Remove user_roles for management.
DELETE ur FROM user_roles ur
JOIN roles r ON r.id = ur.role_id
WHERE r.role_key = 'management';

-- Remove the management role itself.
DELETE FROM roles WHERE role_key = 'management';