-- RCOMSDEP migration 003: documents.version_number
-- Tracks the current version of each document for display.

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS version_number INT NOT NULL DEFAULT 1;
