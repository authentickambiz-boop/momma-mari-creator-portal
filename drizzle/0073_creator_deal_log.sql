-- Personal brand-deal logger. Separate from agency deals so a creator can
-- track their own work without entering approvals, contracts, or payouts.
-- Admin can read every row. Creators only read and write their own creator_id.

CREATE TABLE IF NOT EXISTS creator_deal_log (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  brand TEXT NOT NULL,
  title TEXT,
  stage TEXT NOT NULL,
  amount_display TEXT,
  contact TEXT,
  deliverables TEXT,
  notes TEXT,
  due_on TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS creator_deal_log_creator_idx ON creator_deal_log (creator_id, updated_at);
