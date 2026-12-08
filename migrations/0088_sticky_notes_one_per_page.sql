-- Migration number: 0088 	 2026-12-08T06:26:32.485Z

DELETE FROM sticky_notes WHERE id IN (
  SELECT id FROM (
    SELECT id, row_number() OVER (
      PARTITION BY user_id, target_kind, deck_id, ifnull(page, 0), external_url
      ORDER BY updated_at DESC, id DESC
    ) AS position FROM sticky_notes
  ) WHERE position > 1
);

CREATE UNIQUE INDEX sticky_notes_one_per_deck_page
ON sticky_notes (user_id, deck_id, ifnull(page, 0)) WHERE target_kind = 'deck';
CREATE UNIQUE INDEX sticky_notes_one_per_external
ON sticky_notes (user_id, external_url) WHERE target_kind = 'external';
DROP INDEX sticky_notes_external;
