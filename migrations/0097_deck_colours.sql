-- The pair of colours its author chose for a slide (F52), by its name in
-- src/decks/slide-colours.ts. NULL until they choose. Until then the slide has
-- the pair that goes with it.
ALTER TABLE decks ADD COLUMN colours TEXT;
