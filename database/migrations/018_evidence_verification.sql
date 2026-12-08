-- SAM inspection evidence verification metadata.

ALTER TABLE inspection_evidence
  ADD COLUMN IF NOT EXISTS capture_method ENUM('camera','gallery') NOT NULL DEFAULT 'gallery',
  ADD COLUMN IF NOT EXISTS capture_timestamp DATETIME NULL,
  ADD COLUMN IF NOT EXISTS gps_latitude DECIMAL(10, 7) NULL,
  ADD COLUMN IF NOT EXISTS gps_longitude DECIMAL(10, 7) NULL,
  ADD COLUMN IF NOT EXISTS gps_altitude DECIMAL(10, 2) NULL,
  ADD COLUMN IF NOT EXISTS camera_make VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS camera_model VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS image_width INT NULL,
  ADD COLUMN IF NOT EXISTS image_height INT NULL,
  ADD COLUMN IF NOT EXISTS image_orientation VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS verification_status ENUM('verified','warning','unverified','review_required') NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS verification_reason TEXT NULL;