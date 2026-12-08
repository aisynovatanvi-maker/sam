-- Forward-only migration: auditor module support.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('auditor.module.read', 'Access the auditor workspace and own schedules'),
('auditor.admin.read', 'Monitor auditor schedules, attendance and inspections');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.role_key = 'auditor'
  AND p.permission_key = 'auditor.module.read';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.role_key IN ('sam_administrator', 'audit_manager', 'site_coordinator')
  AND p.permission_key = 'auditor.admin.read';

ALTER TABLE checkin_events
  ADD COLUMN IF NOT EXISTS geofence_status ENUM('not_available', 'within_radius', 'outside_radius') NOT NULL DEFAULT 'not_available' AFTER location_verified,
  ADD COLUMN IF NOT EXISTS distance_from_site_meters DECIMAL(10, 2) NULL AFTER geofence_status;
