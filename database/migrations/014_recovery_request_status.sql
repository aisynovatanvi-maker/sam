-- SAM password recovery request processing

ALTER TABLE password_reset_tokens
  ADD COLUMN IF NOT EXISTS request_status ENUM('pending','approved','rejected','completed','expired') NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS processed_by_user_id BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS processed_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS outcome VARCHAR(255) NULL;

-- Foreign key intentionally omitted for MariaDB compatibility; application enforces validity.
