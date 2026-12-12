-- Expired and missed-deadline deals leave the creator's list until Kamron
-- sets a new date, turns on open posting, or archives them.
-- Offer cards can be archived without removing the row.
-- This adds columns only. It does not remove deals, drafts, payments, or offer answers.

ALTER TABLE deals ADD COLUMN deadline_review TEXT NOT NULL DEFAULT 'clear';
ALTER TABLE deals ADD COLUMN posting_flexible INTEGER NOT NULL DEFAULT 0;
ALTER TABLE deals ADD COLUMN expired_at TEXT;
ALTER TABLE deals ADD COLUMN expiry_reason TEXT;
ALTER TABLE deals ADD COLUMN proposed_post_date TEXT;
ALTER TABLE deals ADD COLUMN proposed_flexible INTEGER NOT NULL DEFAULT 0;
ALTER TABLE deals ADD COLUMN archived_at TEXT;

ALTER TABLE creator_offer_reviews ADD COLUMN archived_at TEXT;
