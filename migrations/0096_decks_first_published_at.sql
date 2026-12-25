-- The new slides of the top page are read in the order in which they first
-- became public (F44-AC44), a few at a time, without reading every deck to sort
-- them (docs/dev/scale-cost.md, COST-AC6).
CREATE INDEX decks_first_published_at ON decks (first_published_at);
