-- Migration number: 0090 	 2026-12-12T08:32:01.577Z
-- Look up one page by its ordered text sequence hash, source language,
-- target language and translation version (F50-AC11).
-- No slide ID, slide revision, page number or original text is stored.
-- A translated outcome holds a JSON array of translated texts.
-- An untranslatable outcome holds NULL. Only the new table is added.
CREATE TABLE page_translations (
  page_hash TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  version TEXT NOT NULL,
  outcome TEXT NOT NULL,
  texts TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (page_hash, source_lang, target_lang, version),
  CONSTRAINT page_translation_texts CHECK ((outcome = 'translated') = (texts IS NOT NULL))
);
