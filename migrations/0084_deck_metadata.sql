ALTER TABLE decks ADD COLUMN manual_title TEXT CHECK (length(manual_title) BETWEEN 1 AND 200);
ALTER TABLE decks ADD COLUMN manual_description TEXT CHECK (length(manual_description) <= 300);

-- What the version HTML and the external page say, kept apart from what
-- readers see (title, description), so that dropping an author's value can
-- bring the source's value back.
ALTER TABLE deployments ADD COLUMN original_title TEXT;
ALTER TABLE deployments ADD COLUMN original_description TEXT;
ALTER TABLE external_slides ADD COLUMN original_title TEXT;
ALTER TABLE external_slides ADD COLUMN original_description TEXT;

-- No author has saved a value yet, so what readers see is what the source said.
UPDATE deployments SET original_title = title, original_description = description;
UPDATE external_slides SET original_title = title;

-- The existing card, search, export, and viewer queries read display metadata
-- from the version and the external slide. Keep those reads consistent with
-- the author values, falling back to the source's when a value is dropped.
-- Each column has its own trigger, so saving one field leaves the other as it is.
-- A version whose HTML has no title goes back to having none, and readers see
-- the name the address gives. An external slide always has a title.
CREATE TRIGGER apply_deck_title AFTER UPDATE OF manual_title ON decks
BEGIN
  UPDATE deployments SET title = coalesce(NEW.manual_title, original_title)
    WHERE deck_id = NEW.id;
  UPDATE external_slides SET title = coalesce(NEW.manual_title, original_title, title)
    WHERE deck_id = NEW.id;
END;

CREATE TRIGGER apply_deck_description AFTER UPDATE OF manual_description ON decks
BEGIN
  UPDATE deployments SET description = CASE WHEN NEW.manual_description IS NULL
      THEN original_description ELSE nullif(NEW.manual_description, '') END
    WHERE deck_id = NEW.id;
END;

-- A version starts as receiving. Finalization writes the HTML metadata into
-- both the original and the shown columns, and the author values win.
CREATE TRIGGER retain_deck_metadata AFTER UPDATE OF title, description ON deployments
WHEN EXISTS (
  SELECT 1 FROM decks WHERE id = NEW.deck_id AND
    ((manual_title IS NOT NULL AND NEW.title IS NOT manual_title) OR
     (manual_description IS NOT NULL AND NEW.description IS NOT nullif(manual_description, '')))
)
BEGIN
  UPDATE deployments SET
    title = coalesce((SELECT manual_title FROM decks WHERE id = NEW.deck_id), NEW.title),
    description = (SELECT CASE WHEN manual_description IS NULL THEN NEW.description ELSE nullif(manual_description, '') END FROM decks WHERE id = NEW.deck_id)
    WHERE id = NEW.id;
END;

-- A fresh read of the external page replaces what it said, and readers follow it
-- unless the author saved a title.
CREATE TRIGGER follow_external_title AFTER UPDATE OF original_title ON external_slides
WHEN NEW.original_title IS NOT NULL
BEGIN
  UPDATE external_slides SET
    title = coalesce((SELECT manual_title FROM decks WHERE id = NEW.deck_id), NEW.original_title)
    WHERE deck_id = NEW.deck_id;
END;
