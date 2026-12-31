-- Migration number: 0101 	 2026-12-31T03:16:25.154Z

-- Pictures of public slides that were taken with their words translated (F50-AC298).
-- The picture lies in the private bucket. One that needs no translation has none, and
-- its outcome says why. A row is of the version that is public, and goes when that is
-- public no more.
CREATE TABLE translated_shots (
  deployment_id TEXT NOT NULL,
  -- Page 0 is the cover.
  page INTEGER NOT NULL CHECK (page >= 0),
  language TEXT NOT NULL,
  -- Which words, and how it was taken. Another one is out of date.
  tag TEXT NOT NULL,
  outcome TEXT NOT NULL,
  object_key TEXT,
  deck_id TEXT NOT NULL,
  kept_at INTEGER NOT NULL,
  PRIMARY KEY (deployment_id, page, language),
  CHECK ((outcome = 'shot') = (object_key IS NOT NULL))
);

CREATE INDEX translated_shots_deck ON translated_shots (deck_id);
CREATE INDEX translated_shots_object_key ON translated_shots (object_key);

-- Objects that no row names: those to be deleted, and one that is being written.
CREATE TABLE translated_shot_leftovers (
  object_key TEXT PRIMARY KEY NOT NULL,
  since INTEGER NOT NULL
);

CREATE INDEX translated_shot_leftovers_since ON translated_shot_leftovers (since);

CREATE TRIGGER translated_shots_delete
AFTER DELETE ON translated_shots
WHEN OLD.object_key IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO translated_shot_leftovers (object_key, since)
  VALUES (OLD.object_key, unixepoch());
END;

CREATE TRIGGER translated_shots_update
AFTER UPDATE OF object_key ON translated_shots
WHEN OLD.object_key IS NOT NULL AND OLD.object_key IS NOT NEW.object_key
BEGIN
  INSERT OR IGNORE INTO translated_shot_leftovers (object_key, since)
  VALUES (OLD.object_key, unixepoch());
END;
