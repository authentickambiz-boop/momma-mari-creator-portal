-- Inbound brand/creator mail stored for Desktop A to poll.
-- Open PRs already use 0073-0075, and main already has 0076, so this file is 0077.

CREATE TABLE email_intake_messages (
  id TEXT PRIMARY KEY,
  recipient_alias TEXT NOT NULL,
  category TEXT NOT NULL,
  sender TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  message_id TEXT,
  dedupe_key TEXT NOT NULL,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unread',
  reply_draft TEXT,
  approval_id TEXT,
  source TEXT NOT NULL DEFAULT 'cloudflare-email-worker',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX email_intake_dedupe_key ON email_intake_messages (dedupe_key);
CREATE UNIQUE INDEX email_intake_message_id ON email_intake_messages (message_id, recipient_alias) WHERE message_id IS NOT NULL;
CREATE INDEX email_intake_status ON email_intake_messages (status, received_at);
CREATE INDEX email_intake_created ON email_intake_messages (created_at);
