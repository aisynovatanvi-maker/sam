-- SAM evidence register metadata

ALTER TABLE inspection_evidence
  ADD COLUMN IF NOT EXISTS description TEXT NULL,
  ADD COLUMN IF NOT EXISTS remark TEXT NULL,
  ADD COLUMN IF NOT EXISTS register_status ENUM('uploaded','ready_for_review','finding_raised','corrective_action_open','closed') NOT NULL DEFAULT 'uploaded',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;
