-- New-creator onboarding checklist. Uses existing W-9, payout, handles, and
-- media kit rows when they are already saved. Does not change agency deals.

CREATE TABLE IF NOT EXISTS creator_start_checklists (
  creator_id TEXT PRIMARY KEY,
  w9_ready_at TEXT,
  payout_method TEXT,
  payout_ready_at TEXT,
  handles_ready_at TEXT,
  guidelines_acked_at TEXT,
  walkthrough_done_at TEXT,
  ready_for_deals_at TEXT,
  updated_at TEXT NOT NULL
);
