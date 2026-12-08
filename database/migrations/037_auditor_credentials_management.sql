-- 037_auditor_credentials_management.sql
ALTER TABLE users
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER account_status;

ALTER TABLE users
  ADD COLUMN credentials_generated_at TIMESTAMP NULL DEFAULT NULL AFTER must_change_password;

ALTER TABLE users
  ADD COLUMN credentials_generated_by_user_id BIGINT UNSIGNED NULL AFTER credentials_generated_at;

ALTER TABLE employees
  ADD UNIQUE KEY uk_employees_user_id (user_id);
