-- Migration number: 0100 	 2026-12-30T13:52:19.000Z

-- The pages of public slides that each kept translation was asked for as (F50-AC288).
-- A row is of the version that is public. It is never changed, and goes when that
-- version is public no more. A title, a description and the text of an article are no
-- page of the slides.
CREATE TABLE slide_translations (
  deployment_id TEXT NOT NULL,
  page INTEGER NOT NULL,
  page_hash TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  version TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  PRIMARY KEY (deployment_id, page, page_hash, source_lang, target_lang, version)
);

CREATE INDEX slide_translations_deck ON slide_translations (deck_id);
