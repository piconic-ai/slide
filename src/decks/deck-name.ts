import type { DeckSlug } from './deck-id'

/** How the key and the name of a deck are spelled. */
export const DECK_NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/

/**
 * Whether a string may be the name of a deck in its address. It is here and
 * not beside `deckSlugSchema`, so that a page can ask it without loading zod.
 */
export const isDeckSlug = (value: string): value is DeckSlug =>
  DECK_NAME.test(value)
