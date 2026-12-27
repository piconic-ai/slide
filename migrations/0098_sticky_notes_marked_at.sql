-- Migration number: 0098 	 2026-12-27T16:10:49.000Z

-- When the owner of a note drew the marker over it, null without one.
ALTER TABLE sticky_notes ADD COLUMN marked_at INTEGER;
