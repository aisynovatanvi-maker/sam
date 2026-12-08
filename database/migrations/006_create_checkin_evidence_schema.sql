-- SAM site check-in and attendance evidence

CREATE TABLE IF NOT EXISTS checkin_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    visit_id BIGINT UNSIGNED NOT NULL,
    employee_id BIGINT UNSIGNED NOT NULL,
    event_type ENUM('check_in', 'check_out') NOT NULL,
    server_recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    client_reported_at TIMESTAMP NULL DEFAULT NULL,
    latitude DECIMAL(10, 7) NULL,
    longitude DECIMAL(10, 7) NULL,
    accuracy_meters DECIMAL(10, 2) NULL,
    location_source ENUM('browser', 'none') NOT NULL DEFAULT 'none',
    location_verified TINYINT(1) NOT NULL DEFAULT 0,
    idempotency_key VARCHAR(128) NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_checkin_visit_event (visit_id, event_type),
    KEY idx_checkin_employee (employee_id),
    KEY idx_checkin_created (created_at),
    CONSTRAINT fk_checkin_visit FOREIGN KEY (visit_id) REFERENCES site_visits (id) ON DELETE RESTRICT,
    CONSTRAINT fk_checkin_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE RESTRICT,
    CONSTRAINT fk_checkin_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS evidence_files (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    checkin_event_id BIGINT UNSIGNED NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_key VARCHAR(500) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    size_bytes BIGINT UNSIGNED NOT NULL,
    sha256_hash CHAR(64) NOT NULL,
    uploaded_by_user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_evidence_storage_key (storage_key),
    KEY idx_evidence_event (checkin_event_id),
    CONSTRAINT fk_evidence_event FOREIGN KEY (checkin_event_id) REFERENCES checkin_events (id) ON DELETE RESTRICT,
    CONSTRAINT fk_evidence_uploaded_by FOREIGN KEY (uploaded_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Check-in permissions.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('visits.checkin', 'Submit site check-in and check-out'),
('evidence.read', 'View evidence metadata and files'),
('evidence.read_own', 'View own evidence metadata and files');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN ('visits.checkin','evidence.read','evidence.read_own');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('visits.checkin','evidence.read_own')
WHERE r.role_key = 'auditor';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('evidence.read')
WHERE r.role_key IN ('site_coordinator','audit_manager','hr');
