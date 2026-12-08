-- Forward-only migration: allow multiple findings to be recorded against one inspection photograph.
ALTER TABLE findings
  ADD COLUMN IF NOT EXISTS comments TEXT NULL AFTER description;

CREATE TABLE IF NOT EXISTS inspection_evidence_findings (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  inspection_evidence_id BIGINT UNSIGNED NOT NULL,
  finding_id BIGINT UNSIGNED NOT NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_inspection_evidence_finding (inspection_evidence_id, finding_id),
  KEY idx_ief_finding (finding_id),
  CONSTRAINT fk_ief_evidence FOREIGN KEY (inspection_evidence_id) REFERENCES inspection_evidence (id) ON DELETE CASCADE,
  CONSTRAINT fk_ief_finding FOREIGN KEY (finding_id) REFERENCES findings (id) ON DELETE CASCADE,
  CONSTRAINT fk_ief_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO inspection_evidence_findings (inspection_evidence_id, finding_id, created_by_user_id)
SELECT ie.id, ie.finding_id, COALESCE(ie.created_by_user_id, f.created_by_user_id)
FROM inspection_evidence ie
JOIN findings f ON f.id = ie.finding_id
WHERE ie.finding_id IS NOT NULL;
