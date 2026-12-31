-- Migration number: 0102 	 2026-12-31T04:46:38.613Z

-- The names of gatherings and communities, and what communities say of themselves, as
-- readers of another language are shown them (F50-AC306, F50-AC309). They are kept by
-- the words themselves, which stand on many pages, and go once nothing has these words
-- any more (F50-AC310).
CREATE TABLE translated_words (
  words TEXT NOT NULL,
  -- 'name', which is written for them to say aloud, or 'text', which is translated.
  kind TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  -- The same words where they stay as they are. Null until there is an answer.
  translated TEXT,
  -- The model and what it was told. Those of an earlier one are shown until they are
  -- written anew.
  version TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  PRIMARY KEY (words, kind, target_lang)
);
