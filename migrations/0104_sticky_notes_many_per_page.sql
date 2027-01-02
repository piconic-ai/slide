-- Migration number: 0104 	 2027-01-02T14:00:00.000Z

-- A page may have any number of notes, and so may slides that tell no page (F48-AC101).
-- v0.4.51 names these indexes to stick a note, and cannot without them: it is told in
-- docs/dev/deploy.md. What they found is found by the other two.
DROP INDEX sticky_notes_one_per_deck_page;
DROP INDEX sticky_notes_one_per_external;
CREATE INDEX sticky_notes_external ON sticky_notes(user_id, external_url);
