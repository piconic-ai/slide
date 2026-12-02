ALTER TABLE external_talks ADD COLUMN linked_deck_id TEXT REFERENCES decks(id) ON DELETE CASCADE;
CREATE INDEX external_talks_linked_deck ON external_talks(linked_deck_id);
