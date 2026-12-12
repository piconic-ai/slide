-- Migration number: 0091 	 2026-12-12T09:14:03.089Z
-- Record one row per newly translated page. Serving a stored translation adds no row (F50-AC15, F50-AC17).
-- chars counts source characters toward the monthly limit (F50-AC14).
-- owner_user_id identifies the slide author for the short-term limit (F50-AC16).
-- Like sticky_notes.user_id, owner_user_id intentionally has no foreign key.
-- This migration adds only the new table and its indexes. Existing objects stay unchanged.
CREATE TABLE translation_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_user_id TEXT NOT NULL,
  chars INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX translation_usage_recent ON translation_usage(created_at);
CREATE INDEX translation_usage_owner ON translation_usage(owner_user_id, created_at);
