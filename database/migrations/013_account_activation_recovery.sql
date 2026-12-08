-- SAM account activation and password recovery

ALTER TABLE users MODIFY account_status ENUM('active','locked','disabled','pending_activation') NOT NULL DEFAULT 'active';

CREATE TABLE IF NOT EXISTS account_activation_tokens (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    consumed_at TIMESTAMP NULL DEFAULT NULL,
    created_by_user_id BIGINT UNSIGNED NULL,
    UNIQUE KEY uq_activation_token_hash (token_hash),
    KEY idx_activation_user (user_id),
    KEY idx_activation_expires (expires_at),
    CONSTRAINT fk_activation_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_activation_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Permissions.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('accounts.provision', 'Provision employee login accounts'),
('recovery.requests.read', 'View password recovery requests'),
('recovery.requests.manage', 'Approve or revoke password recovery requests');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN ('accounts.provision','recovery.requests.read','recovery.requests.manage');

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key = 'accounts.provision'
WHERE r.role_key = 'hr';
