-- RCOMSDEP migration 002: workflow_instances.current_stage
-- Added after initial schema: workflow instances track the stage index they are
-- executing so in-flight instances resume correctly.

ALTER TABLE workflow_instances
  ADD COLUMN IF NOT EXISTS current_stage INT NOT NULL DEFAULT 0 AFTER status;
