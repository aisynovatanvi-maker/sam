ALTER TABLE employees
  ADD COLUMN address TEXT NULL AFTER phone,
  ADD COLUMN joining_date DATE NULL AFTER job_title;
