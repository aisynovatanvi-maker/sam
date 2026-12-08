-- Idempotency support for submission notifications.
ALTER TABLE notifications
  ADD COLUMN dedupe_key VARCHAR(191) NULL AFTER related_id,
  ADD UNIQUE KEY uq_notifications_dedupe_key (dedupe_key);
