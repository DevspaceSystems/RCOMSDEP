-- RCOMSDEP migration 004: department_id on stores_requests and leave_requests
-- Needed by scope queries ("department-scoped queues").

ALTER TABLE stores_requests
  ADD COLUMN IF NOT EXISTS department_id INT NULL;
ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS department_id INT NULL;
