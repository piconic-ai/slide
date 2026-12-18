-- Migration number: 0093 	 2026-12-18T06:52:38.643Z
CREATE TABLE deck_translations (
  deck_id TEXT NOT NULL,
  page_hash TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  version TEXT NOT NULL,
  PRIMARY KEY (deck_id, page_hash, source_lang, target_lang, version)
);

CREATE INDEX deck_translations_key
  ON deck_translations (page_hash, source_lang, target_lang, version, deck_id);
