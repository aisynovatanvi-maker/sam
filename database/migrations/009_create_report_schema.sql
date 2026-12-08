-- SAM report generation and controlled revisions

CREATE TABLE IF NOT EXISTS reports (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    report_number VARCHAR(50) NOT NULL,
    inspection_id BIGINT UNSIGNED NOT NULL,
    site_id BIGINT UNSIGNED NOT NULL,
    client_id BIGINT UNSIGNED NOT NULL,
    status ENUM('draft', 'submitted', 'changes_requested', 'approved', 'issued') NOT NULL DEFAULT 'draft',
    current_revision_id BIGINT UNSIGNED NULL,
    created_by_user_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_reports_report_number (report_number),
    KEY idx_reports_inspection (inspection_id),
    KEY idx_reports_site (site_id),
    KEY idx_reports_client (client_id),
    CONSTRAINT fk_reports_inspection FOREIGN KEY (inspection_id) REFERENCES inspections (id) ON DELETE RESTRICT,
    CONSTRAINT fk_reports_site FOREIGN KEY (site_id) REFERENCES sites (id) ON DELETE RESTRICT,
    CONSTRAINT fk_reports_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT,
    CONSTRAINT fk_reports_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_revisions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    report_id BIGINT UNSIGNED NOT NULL,
    revision_number INT UNSIGNED NOT NULL,
    status ENUM('draft', 'submitted', 'changes_requested', 'approved', 'issued') NOT NULL DEFAULT 'draft',
    previous_revision_id BIGINT UNSIGNED NULL,
    correction_reason TEXT NULL,
    snapshot_json LONGTEXT NOT NULL,
    prepared_by_user_id BIGINT UNSIGNED NOT NULL,
    submitted_at DATETIME NULL,
    reviewed_by_user_id BIGINT UNSIGNED NULL,
    review_comments TEXT NULL,
    approved_by_user_id BIGINT UNSIGNED NULL,
    approved_at DATETIME NULL,
    issued_by_user_id BIGINT UNSIGNED NULL,
    issued_at DATETIME NULL,
    word_storage_key VARCHAR(500) NULL,
    pdf_storage_key VARCHAR(500) NULL,
    word_sha256 CHAR(64) NULL,
    pdf_sha256 CHAR(64) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_report_revision_number (report_id, revision_number),
    KEY idx_revision_report (report_id),
    KEY idx_revision_status (status),
    CONSTRAINT fk_revision_report FOREIGN KEY (report_id) REFERENCES reports (id) ON DELETE RESTRICT,
    CONSTRAINT fk_revision_previous FOREIGN KEY (previous_revision_id) REFERENCES report_revisions (id) ON DELETE SET NULL,
    CONSTRAINT fk_revision_prepared_by FOREIGN KEY (prepared_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT fk_revision_reviewed_by FOREIGN KEY (reviewed_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_revision_approved_by FOREIGN KEY (approved_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_revision_issued_by FOREIGN KEY (issued_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE reports ADD CONSTRAINT fk_reports_current_revision FOREIGN KEY (current_revision_id) REFERENCES report_revisions (id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS report_review_comments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    revision_id BIGINT UNSIGNED NOT NULL,
    author_user_id BIGINT UNSIGNED NOT NULL,
    comment TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_comment_revision (revision_id),
    CONSTRAINT fk_comment_revision FOREIGN KEY (revision_id) REFERENCES report_revisions (id) ON DELETE CASCADE,
    CONSTRAINT fk_comment_author FOREIGN KEY (author_user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Report permissions.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('reports.read', 'View reports'),
('reports.read_own', 'View own prepared reports'),
('reports.create', 'Create report drafts'),
('reports.submit', 'Submit reports for review'),
('reports.review', 'Review reports and request changes'),
('reports.approve', 'Approve report revisions'),
('reports.issue', 'Issue approved report revisions'),
('reports.download', 'Download report files'),
('reports.correct', 'Create corrected report revisions');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN ('reports.read','reports.read_own','reports.create','reports.submit','reports.review','reports.approve','reports.issue','reports.download','reports.correct');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('reports.read','reports.review','reports.approve','reports.issue','reports.download')
WHERE r.role_key = 'audit_manager';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('reports.read_own','reports.create','reports.submit','reports.download')
WHERE r.role_key = 'auditor';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('reports.read','reports.download')
WHERE r.role_key IN ('site_coordinator','hr');
