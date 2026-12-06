ALTER TABLE decks ADD COLUMN manual_title TEXT CHECK (length(manual_title) BETWEEN 1 AND 200);
ALTER TABLE decks ADD COLUMN manual_description TEXT CHECK (length(manual_description) <= 300);

-- The existing card, search, export, and viewer queries read display metadata
-- from the version. Keep those reads consistent with the author's edits.
CREATE TRIGGER apply_deck_metadata AFTER UPDATE OF manual_title, manual_description ON decks
BEGIN
  UPDATE deployments SET
    title = coalesce(NEW.manual_title, title),
    description = CASE WHEN NEW.manual_description IS NULL THEN description ELSE nullif(NEW.manual_description, '') END
    WHERE deck_id = NEW.id;
  UPDATE external_slides SET title = NEW.manual_title
    WHERE deck_id = NEW.id AND NEW.manual_title IS NOT NULL;
END;

-- A version starts as receiving. Finalization extracts its HTML metadata.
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
