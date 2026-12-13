-- Migration number: 0092 	 2026-12-13T00:00:00.000Z
-- Authors who do not let the service translate their slides (F50-AC29).
-- A row stops translation for every slide of the account, stored translations
-- included. An author without a row is translated.
-- Like notification_opt_outs, user_id has no foreign key, and the row goes
-- when the account is deleted.
CREATE TABLE translation_opt_outs (
  user_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
