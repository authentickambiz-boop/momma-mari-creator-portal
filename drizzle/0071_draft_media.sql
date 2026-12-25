-- Local video bytes for a creator's draft preview. upload_error keeps the
-- last failure she can read (including a reference id) when a row stays
-- "uploading". Existing rows are not rewritten.

ALTER TABLE drafts ADD COLUMN media_stored INTEGER NOT NULL DEFAULT 0;
ALTER TABLE drafts ADD COLUMN upload_error TEXT;
