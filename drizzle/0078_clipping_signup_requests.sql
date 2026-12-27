-- Streamer clipping signup requests. Saved for Kamron to review.
-- This does not change any existing deal row.
-- MariClare's KOSBLING deal is left exactly as it is.
-- Nothing here deletes data, sends mail, creates an account, or takes payment.
-- Open PR 242 already uses 0073-0075, and main already has 0076 and 0077, so this file is 0078.

CREATE TABLE clipping_signup_requests (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  links TEXT,
  main_platform TEXT,
  games TEXT,
  plan_interest TEXT,
  streams_per_week TEXT,
  stream_length TEXT,
  creator_note TEXT,
  leave_out TEXT,
  rights_confirmed INTEGER NOT NULL,
  notes TEXT,
  status TEXT NOT NULL,
  account_created INTEGER NOT NULL,
  payment_taken INTEGER NOT NULL,
  ip TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX clipping_signup_pending_email ON clipping_signup_requests (email) WHERE status = 'awaiting_kamron_review';
CREATE INDEX clipping_signup_created_idx ON clipping_signup_requests (created_at);
