-- SAM site assignments and scheduled visits

CREATE TABLE IF NOT EXISTS site_assignments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    employee_id BIGINT UNSIGNED NOT NULL,
    site_id BIGINT UNSIGNED NOT NULL,
    status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    effective_from DATE NULL,
    effective_to DATE NULL,
    created_by_user_id BIGINT UNSIGNED NULL,
    updated_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_assignment_employee_site_start (employee_id, site_id, effective_from),
    KEY idx_assignment_employee (employee_id),
    KEY idx_assignment_site (site_id),
    KEY idx_assignment_status (status),
    CONSTRAINT fk_assignment_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE RESTRICT,
    CONSTRAINT fk_assignment_site FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE RESTRICT,
    CONSTRAINT fk_assignment_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_assignment_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS site_visits (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    site_id BIGINT UNSIGNED NOT NULL,
    employee_id BIGINT UNSIGNED NOT NULL,
    assignment_id BIGINT UNSIGNED NULL,
    planned_start DATETIME NOT NULL,
    planned_end DATETIME NOT NULL,
    actual_start TIMESTAMP NULL DEFAULT NULL,
    actual_end TIMESTAMP NULL DEFAULT NULL,
    status ENUM('scheduled', 'in_progress', 'completed', 'cancelled', 'no_show') NOT NULL DEFAULT 'scheduled',
    purpose VARCHAR(200) NULL,
    notes TEXT NULL,
    created_by_user_id BIGINT UNSIGNED NULL,
    updated_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_visit_site (site_id),
    KEY idx_visit_employee (employee_id),
    KEY idx_visit_assignment (assignment_id),
    KEY idx_visit_status (status),
    KEY idx_visit_planned_start (planned_start),
    CONSTRAINT fk_visit_site FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE RESTRICT,
    CONSTRAINT fk_visit_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE RESTRICT,
    CONSTRAINT fk_visit_assignment FOREIGN KEY (assignment_id) REFERENCES site_assignments (id) ON DELETE SET NULL,
    CONSTRAINT fk_visit_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_visit_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Scheduling permissions.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('site_assignments.read', 'View site assignments'),
('site_assignments.read_self', 'View own site assignments'),
('site_assignments.manage', 'Create and update site assignments'),
('site_visits.read', 'View scheduled site visits'),
('site_visits.read_self', 'View own scheduled site visits'),
('site_visits.manage', 'Create, reschedule and cancel site visits');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN ('site_assignments.read','site_assignments.read_self','site_assignments.manage','site_visits.read','site_visits.read_self','site_visits.manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('site_assignments.read','site_assignments.manage','site_visits.read','site_visits.manage')
WHERE r.role_key = 'site_coordinator';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('site_assignments.read','site_visits.read')
WHERE r.role_key IN ('audit_manager','hr');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('site_assignments.read_self','site_visits.read_self')
WHERE r.role_key = 'auditor';
