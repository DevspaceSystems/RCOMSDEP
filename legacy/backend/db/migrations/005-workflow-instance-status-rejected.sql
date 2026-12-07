-- RCOMSDEP migration 005: workflow_instances.status — allow 'rejected'
-- Return-for-clarification leaves the instance in_progress; rejection sets
-- the instance status to 'rejected'.

ALTER TABLE workflow_instances
  MODIFY COLUMN status ENUM('in_progress', 'completed', 'cancelled', 'rejected') NOT NULL DEFAULT 'in_progress';
