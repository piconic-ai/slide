-- Migration number: 0099 	 2026-12-27T16:51:23.000Z

-- When the article was published for the first time (F54-AC19), null until then.
-- An article published before this column has no such time and stays null: the
-- table never held one, and the last write may be a later edit. Stopped and
-- published again, it has the time of that.
ALTER TABLE articles ADD COLUMN first_published_at INTEGER;
