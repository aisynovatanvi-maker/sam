-- SAM client relationship profile fields

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS contact_person VARCHAR(150) NULL AFTER name,
  ADD COLUMN IF NOT EXISTS industry VARCHAR(120) NULL AFTER contact_person,
  ADD COLUMN IF NOT EXISTS website VARCHAR(255) NULL AFTER industry;

ALTER TABLE clients
  ADD INDEX IF NOT EXISTS idx_clients_contact_person (contact_person);
