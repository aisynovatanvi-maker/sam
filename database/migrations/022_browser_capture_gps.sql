-- SAM browser capture GPS for inspection evidence

ALTER TABLE inspection_evidence
  ADD COLUMN IF NOT EXISTS browser_latitude DECIMAL(10, 7) NULL,
  ADD COLUMN IF NOT EXISTS browser_longitude DECIMAL(10, 7) NULL,
  ADD COLUMN IF NOT EXISTS browser_accuracy_meters DECIMAL(10, 2) NULL,
  ADD COLUMN IF NOT EXISTS browser_capture_timestamp DATETIME NULL;
