-- SAM employee, availability and leave schema foundation

CREATE TABLE IF NOT EXISTS employees (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    employee_code VARCHAR(50) NOT NULL,
    full_name VARCHAR(200) NOT NULL,
    work_email VARCHAR(254) NOT NULL,
    phone VARCHAR(30) NULL,
    department VARCHAR(100) NULL,
    job_title VARCHAR(100) NULL,
    auditor_eligible TINYINT(1) NOT NULL DEFAULT 0,
    employment_status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    user_id BIGINT UNSIGNED NULL,
    created_by_user_id BIGINT UNSIGNED NULL,
    updated_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_employees_employee_code (employee_code),
    UNIQUE KEY uq_employees_work_email (work_email),
    KEY idx_employees_user_id (user_id),
    CONSTRAINT fk_employees_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_employees_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT fk_employees_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employee_availability (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    employee_id BIGINT UNSIGNED NOT NULL,
    available_from DATE NOT NULL,
    available_to DATE NOT NULL,
    availability_status ENUM('available', 'unavailable', 'tentative') NOT NULL DEFAULT 'available',
    notes VARCHAR(255) NULL,
    created_by_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_availability_employee (employee_id),
    KEY idx_availability_dates (available_from, available_to),
    CONSTRAINT fk_availability_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
    CONSTRAINT fk_availability_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leave_requests (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    employee_id BIGINT UNSIGNED NOT NULL,
    leave_type VARCHAR(50) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    reason TEXT NOT NULL,
    status ENUM('pending', 'approved', 'rejected', 'withdrawn') NOT NULL DEFAULT 'pending',
    decision_by_user_id BIGINT UNSIGNED NULL,
    decision_note TEXT NULL,
    decided_at TIMESTAMP NULL DEFAULT NULL,
    withdrawn_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_leave_employee (employee_id),
    KEY idx_leave_status (status),
    KEY idx_leave_dates (start_date, end_date),
    CONSTRAINT fk_leave_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE,
    CONSTRAINT fk_leave_decision_by FOREIGN KEY (decision_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Additional SAM permissions.
INSERT IGNORE INTO permissions (permission_key, description) VALUES
('employees.read', 'View employee records'),
('employees.read_self', 'View own employee profile'),
('employees.manage', 'Create and update employee records'),
('availability.read', 'View availability records'),
('availability.read_self', 'View own availability'),
('availability.manage', 'Manage all availability records'),
('availability.manage_self', 'Manage own availability'),
('leave.read', 'View leave requests'),
('leave.read_self', 'View own leave requests'),
('leave.create', 'Create leave requests'),
('leave.decide', 'Approve or reject leave requests');

-- Permission assignments.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.role_key = 'sam_administrator'
  AND p.permission_key IN (
    'employees.read','employees.read_self','employees.manage',
    'availability.read','availability.read_self','availability.manage','availability.manage_self',
    'leave.read','leave.read_self','leave.create','leave.decide'
  );

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN (
  'employees.read','employees.manage','employees.read_self',
  'availability.read','availability.manage',
  'leave.read','leave.decide'
)
WHERE r.role_key = 'hr';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN (
  'employees.read','availability.read','leave.read'
)
WHERE r.role_key = 'site_coordinator';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN (
  'employees.read_self','availability.read_self','availability.manage_self',
  'leave.read_self','leave.create'
)
WHERE r.role_key = 'auditor';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
ON p.permission_key IN (
  'employees.read','leave.read'
)
WHERE r.role_key = 'audit_manager';
