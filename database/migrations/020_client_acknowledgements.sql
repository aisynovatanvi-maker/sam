-- SAM client acknowledgement workflow

CREATE TABLE IF NOT EXISTS inspection_acknowledgements (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    inspection_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    report_revision_id BIGINT UNSIGNED NULL,
    acknowledgement_type ENUM('acknowledged','objection') NOT NULL DEFAULT 'acknowledged',
    comment TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_ack_inspection (inspection_id),
    KEY idx_ack_user (user_id),
    CONSTRAINT fk_ack_inspection FOREIGN KEY (inspection_id) REFERENCES inspections (id) ON DELETE CASCADE,
    CONSTRAINT fk_ack_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
