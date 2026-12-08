-- SAM evidence metadata support

ALTER TABLE evidence_files ADD COLUMN IF NOT EXISTS metadata_json TEXT NULL;
