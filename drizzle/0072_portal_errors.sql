-- Server-side portal failures a bot can look up by the reference id shown
-- to a creator. Messages are already redacted. Existing rows are not rewritten.

CREATE TABLE portal_errors (
  id TEXT PRIMARY KEY,
  ref TEXT NOT NULL,
  route TEXT NOT NULL,
  label TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX portal_errors_ref_idx ON portal_errors (ref);
CREATE INDEX portal_errors_created_idx ON portal_errors (created_at);
