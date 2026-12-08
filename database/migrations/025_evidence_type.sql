-- Forward-only migration: evidence type support for check-in/check-out photographs.
ALTER TABLE evidence_files
  ADD COLUMN IF NOT EXISTS evidence_type ENUM('check_in','check_out','inspection') NOT NULL DEFAULT 'check_in' AFTER checkin_event_id;

UPDATE evidence_files ef
  JOIN checkin_events ce ON ce.id = ef.checkin_event_id
  SET ef.evidence_type = CASE ce.event_type WHEN 'check_out' THEN 'check_out' ELSE 'check_in' END
  WHERE ef.checkin_event_id IS NOT NULL;

UPDATE evidence_files
  SET evidence_type = 'inspection'
  WHERE checkin_event_id IS NULL;
