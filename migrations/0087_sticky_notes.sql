-- Migration number: 0087 	 2026-12-08T03:00:00.000Z
-- A reader's sticky note on a slide: private to its owner (F48-AC8). It points
-- at a slide and a page number, not at a version (F48-AC27), and the page may
-- be absent (F48-AC13). user_id and deck_id are deliberately not foreign keys,
-- so deleting a deck or an author never deletes the reader's note, and the title,
-- handle and slug the slide had when it was stuck stay with the note. An
-- external slide (target_kind 'external') is named by its normalized URL.
-- A new table only: nothing existing is touched or dropped.
CREATE TABLE sticky_notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  deck_id TEXT,
  external_url TEXT,
  page INTEGER,
  note TEXT NOT NULL,
  color TEXT NOT NULL,
  slide_title TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  slide_slug TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CONSTRAINT sticky_note_color CHECK (color IN ('red','orange','yellow','green','navy')),
  CONSTRAINT sticky_note_page CHECK (page IS NULL OR page BETWEEN 1 AND 9999),
  CONSTRAINT sticky_note_target CHECK (
    (target_kind = 'deck' AND deck_id IS NOT NULL AND slide_slug IS NOT NULL AND external_url IS NULL)
    OR (target_kind = 'external' AND external_url IS NOT NULL AND deck_id IS NULL AND slide_slug IS NULL AND page IS NULL)
  )
);
CREATE INDEX sticky_notes_deck ON sticky_notes(user_id, deck_id);
CREATE INDEX sticky_notes_external ON sticky_notes(user_id, external_url);
CREATE INDEX sticky_notes_recent ON sticky_notes(user_id, updated_at DESC);
