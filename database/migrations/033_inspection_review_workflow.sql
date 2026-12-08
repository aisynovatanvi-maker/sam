-- Inspection review and approval workflow.
-- Adds a real, persistent review state to inspections (previously inferred from report status),
-- an immutable decision history, and management permissions for review actions.

ALTER TABLE inspections
  ADD COLUMN review_status ENUM('under_review', 'approved', 'amendment_requested', 'rejected')
    NOT NULL DEFAULT 'under_review' AFTER status;

ALTER TABLE inspections ADD COLUMN review_started_at DATETIME NULL AFTER submitted_by_user_id;
ALTER TABLE inspections ADD COLUMN reviewed_by_user_id BIGINT UNSIGNED NULL AFTER review_started_at;
ALTER TABLE inspections ADD COLUMN reviewed_at DATETIME NULL AFTER reviewed_by_user_id;
ALTER TABLE inspections ADD COLUMN review_remarks TEXT NULL AFTER reviewed_at;
ALTER TABLE inspections ADD COLUMN amendment_submission_no INT NOT NULL DEFAULT 0 AFTER review_remarks;

UPDATE inspections SET review_status = 'under_review' WHERE status IN ('submitted', 'amended');

CREATE TABLE IF NOT EXISTS inspection_reviews (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  inspection_id BIGINT UNSIGNED NOT NULL,
  decision ENUM('review_started', 'approved', 'amendment_requested', 'amendment_resubmitted', 'rejected') NOT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  previous_review_status ENUM('under_review', 'approved', 'amendment_requested', 'rejected') NULL,
  new_review_status ENUM('under_review', 'approved', 'amendment_requested', 'rejected') NOT NULL,
  remarks TEXT NULL,
  finding_ids JSON NULL,
  checklist_item_ids JSON NULL,
  resubmission_no INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_inspection_reviews_inspection (inspection_id, created_at),
  KEY idx_inspection_reviews_actor (actor_user_id),
  CONSTRAINT fk_inspection_reviews_inspection FOREIGN KEY (inspection_id) REFERENCES inspections (id) ON DELETE CASCADE,
  CONSTRAINT fk_inspection_reviews_actor FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO permissions (permission_key, description) VALUES
  ('inspections.review', 'Review submitted inspections and evidence'),
  ('inspections.approve', 'Approve, reject or request amendments to submitted inspections');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN ('inspections.review', 'inspections.approve', 'reports.create')
WHERE r.role_key IN ('sam_administrator', 'audit_manager');

-- Inspection photographs were stored with the check-in default because the upload
-- service did not set evidence_type. Repair existing rows so attendance evidence
-- and inspection evidence can be separated reliably.
UPDATE evidence_files ef
  JOIN inspection_evidence ie ON ie.evidence_file_id = ef.id
SET ef.evidence_type = 'inspection'
WHERE ef.checkin_event_id IS NULL;
