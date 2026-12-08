-- Forward-only migration: capture auditor-entered finding status as free text without changing the workflow status enum.
ALTER TABLE findings
  ADD COLUMN IF NOT EXISTS manual_status VARCHAR(100) NULL AFTER status;
