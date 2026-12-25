-- Lookup index for the signed-in home. Promo images read the newest messages
-- for a few threads. Without this, every home view scanned the whole
-- gmail_bridge_messages table, including snippet and attachments_json.
-- This does not delete or rewrite any row.

CREATE INDEX IF NOT EXISTS gmail_bridge_messages_thread_created
  ON gmail_bridge_messages (thread_row_id, created_at);

CREATE INDEX IF NOT EXISTS gmail_bridge_threads_deal
  ON gmail_bridge_threads (deal_id);

CREATE INDEX IF NOT EXISTS gmail_bridge_threads_gmail
  ON gmail_bridge_threads (thread_id);
