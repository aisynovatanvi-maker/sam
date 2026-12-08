-- SAM report sharing status

ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS shared_at TIMESTAMP NULL DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS shared_by_user_id BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS shared_to_client_id BIGINT UNSIGNED NULL;

CREATE TABLE IF NOT EXISTS report_shares (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    report_id BIGINT UNSIGNED NOT NULL,
    revision_id BIGINT UNSIGNED NOT NULL,
    shared_by_user_id BIGINT UNSIGNED NOT NULL,
    client_id BIGINT UNSIGNED NOT NULL,
    notification_id BIGINT UNSIGNED NULL,
    shared_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_rs_report (report_id),
    CONSTRAINT fk_rs_report FOREIGN KEY (report_id) REFERENCES reports (id) ON DELETE CASCADE,
    CONSTRAINT fk_rs_revision FOREIGN KEY (revision_id) REFERENCES report_revisions (id) ON DELETE RESTRICT,
    CONSTRAINT fk_rs_user FOREIGN KEY (shared_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT fk_rs_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
