CREATE TABLE external_slides (
  deck_id TEXT PRIMARY KEY NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  title TEXT NOT NULL,
  frame_refusal TEXT CONSTRAINT external_slide_frame_refusal CHECK (frame_refusal IN ('x-frame-options', 'frame-ancestors')),
  published_at INTEGER,
  released_at INTEGER
);

CREATE UNIQUE INDEX external_slides_claim
  ON external_slides(normalized_url) WHERE released_at IS NULL;

-- Release the URL as part of the same write that deletes the deck. Keep its
-- registration until purge so deletion cannot reset the daily allowance.
CREATE TRIGGER release_external_slide AFTER UPDATE OF deleted_at ON decks
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE external_slides SET released_at = NEW.deleted_at WHERE deck_id = NEW.id;
END;

-- Older upload workers rename abandoned drafts while marking them deleted.
-- Author deletion preserves the slug and still releases the URL.
CREATE TRIGGER preserve_external_draft BEFORE UPDATE OF slug, deleted_at ON decks
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
  AND NEW.slug <> OLD.slug AND NEW.slug LIKE 'gone-%'
  AND EXISTS (SELECT 1 FROM external_slides WHERE deck_id = OLD.id)
BEGIN
  SELECT RAISE(IGNORE);
END;
