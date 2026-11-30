-- Migration number: 0072 	 2026-11-30T02:29:52.295Z
CREATE TABLE external_talks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  gather_key TEXT NOT NULL,
  meeting_url TEXT NOT NULL,
  url TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  title TEXT NOT NULL,
  presenter TEXT NOT NULL,
  player_url TEXT,
  added_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX external_talks_gather_url ON external_talks(gather_key, normalized_url);
CREATE INDEX external_talks_community ON external_talks(community_id);
