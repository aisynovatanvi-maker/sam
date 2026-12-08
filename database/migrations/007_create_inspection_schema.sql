-- SAM inspection records, findings and corrective actions

CREATE TABLE IF NOT EXISTS inspections (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    visit_id BIGINT UNSIGNED NOT NULL,
    site_id BIGINT UNSIGNED NOT NULL,
    employee_id BIGINT UNSIGNED NOT NULL,
    reinspection_of_inspection_id BIGINT UNSIGNED NULL,
    status ENUM('draft', 'submitted', 'amended') NOT NULL DEFAULT 'draft',
    inspection_date DATETIME NOT NULL,
    summary TEXT NULL,
    notes TEXT NULL,
    submitted_at DATETIME NULL,
    submitted_by_user_id BIGINT UNSIGNED NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    updated_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_inspection_visit (visit_id),
    KEY idx_inspection_site (site_id),
    KEY idx_inspection_employee (employee_id),
    KEY idx_inspection_status (status),
    CONSTRAINT fk_inspection_visit FOREIGN KEY (visit_id) REFERENCES site_visits (id) ON DELETE RESTRICT,
    CONSTRAINT fk_inspection_site FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE RESTRICT,
    CONSTRAINT fk_inspection_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE RESTRICT,
    CONSTRAINT fk_inspection_reinspection FOREIGN KEY (reinspection_of_inspection_id) REFERENCES inspections (id) ON DELETE SET NULL,
    CONSTRAINT fk_inspection_submitted_by FOREIGN KEY (submitted_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_inspection_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT fk_inspection_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inspection_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    inspection_id BIGINT UNSIGNED NOT NULL,
    category VARCHAR(100) NULL,
    item_reference VARCHAR(100) NULL,
    description TEXT NOT NULL,
    observed_condition TEXT NULL,
    result ENUM('compliant', 'non_compliant', 'not_applicable', 'requires_review') NOT NULL DEFAULT 'requires_review',
    notes TEXT NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_item_inspection (inspection_id),
    CONSTRAINT fk_item_inspection FOREIGN KEY (inspection_id) REFERENCES inspections (id) ON DELETE CASCADE,
    CONSTRAINT fk_item_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS findings (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    inspection_id BIGINT UNSIGNED NOT NULL,
    inspection_item_id BIGINT UNSIGNED NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    severity ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
    category VARCHAR(100) NULL,
    status ENUM('open', 'in_progress', 'resolved_pending_verification', 'verified', 'closed') NOT NULL DEFAULT 'open',
    assigned_to_user_id BIGINT UNSIGNED NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    updated_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_finding_inspection (inspection_id),
    KEY idx_finding_item (inspection_item_id),
    KEY idx_finding_status (status),
    CONSTRAINT fk_finding_inspection FOREIGN KEY (inspection_id) REFERENCES inspections (id) ON DELETE CASCADE,
    CONSTRAINT fk_finding_item FOREIGN KEY (inspection_item_id) REFERENCES inspection_items (id) ON DELETE SET NULL,
    CONSTRAINT fk_finding_assigned_to FOREIGN KEY (assigned_to_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_finding_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT fk_finding_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS corrective_actions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    finding_id BIGINT UNSIGNED NOT NULL,
    action_text TEXT NOT NULL,
    owner_user_id BIGINT UNSIGNED NULL,
    target_date DATE NULL,
    status ENUM('open', 'in_progress', 'completed_pending_verification', 'verified', 'closed') NOT NULL DEFAULT 'open',
    completion_notes TEXT NULL,
    completed_at DATETIME NULL,
    verified_by_user_id BIGINT UNSIGNED NULL,
    verified_at DATETIME NULL,
    reinspection_notes TEXT NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    updated_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_action_finding (finding_id),
    KEY idx_action_owner (owner_user_id),
    KEY idx_action_status (status),
    CONSTRAINT fk_action_finding FOREIGN KEY (finding_id) REFERENCES findings (id) ON DELETE CASCADE,
    CONSTRAINT fk_action_owner FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_action_verified_by FOREIGN KEY (verified_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_action_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT fk_action_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inspection_evidence (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    inspection_id BIGINT UNSIGNED NULL,
    finding_id BIGINT UNSIGNED NULL,
    corrective_action_id BIGINT UNSIGNED NULL,
    evidence_file_id BIGINT UNSIGNED NOT NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_ie_inspection (inspection_id),
    KEY idx_ie_finding (finding_id),
    KEY idx_ie_action (corrective_action_id),
    CONSTRAINT fk_ie_inspection FOREIGN KEY (inspection_id) REFERENCES inspections (id) ON DELETE CASCADE,
    CONSTRAINT fk_ie_finding FOREIGN KEY (finding_id) REFERENCES findings (id) ON DELETE CASCADE,
    CONSTRAINT fk_ie_action FOREIGN KEY (corrective_action_id) REFERENCES corrective_actions (id) ON DELETE CASCADE,
    CONSTRAINT fk_ie_evidence FOREIGN KEY (evidence_file_id) REFERENCES evidence_files (id) ON DELETE RESTRICT,
    CONSTRAINT fk_ie_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Inspection permissions.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('inspections.read', 'View inspection records'),
('inspections.read_self', 'View own inspection records'),
('inspections.create', 'Create inspection records'),
('inspections.update', 'Update draft inspections'),
('inspections.submit', 'Submit inspections'),
('findings.read', 'View findings'),
('findings.manage', 'Create and update findings'),
('corrective_actions.read', 'View corrective actions'),
('corrective_actions.manage', 'Create and update corrective actions'),
('corrective_actions.verify', 'Verify corrective action completion');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN ('inspections.read','inspections.read_self','inspections.create','inspections.update','inspections.submit','findings.read','findings.manage','corrective_actions.read','corrective_actions.manage','corrective_actions.verify');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('inspections.read','findings.read','findings.manage','corrective_actions.read','corrective_actions.manage','corrective_actions.verify')
WHERE r.role_key = 'audit_manager';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('inspections.read_self','inspections.create','inspections.update','inspections.submit','findings.read','corrective_actions.read','corrective_actions.manage')
WHERE r.role_key = 'auditor';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('inspections.read','findings.read','corrective_actions.read')
WHERE r.role_key IN ('site_coordinator','hr');
