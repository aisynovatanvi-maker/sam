ALTER TABLE report_revisions
  ADD COLUMN IF NOT EXISTS review_started_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS review_started_by_user_id BIGINT UNSIGNED NULL;

ALTER TABLE report_shares
  ADD UNIQUE KEY IF NOT EXISTS uq_report_share_revision (report_id, revision_id);
