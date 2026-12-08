-- SAM inspection evidence upload support.
-- Evidence files may now be attached to an inspection/finding directly instead of
-- requiring a check-in event. Existing check-in evidence remains unchanged.

ALTER TABLE evidence_files
  MODIFY COLUMN checkin_event_id BIGINT UNSIGNED NULL;
