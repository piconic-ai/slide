/**
 * How the new slides of the top page go on past the first ones (F44-AC13).
 * This file reaches the browser, so it holds no parser; the server reads the
 * same query with src/site/home-more-query.ts.
 *
 * A list asks for its next cards after the last one it shows, by the keys
 * the list is sorted on, not by how many it skipped: a slide published in
 * between then neither repeats a card nor hides one.
 */

/** How many cards one press of "show more" adds at most (F44-AC13). */
export const HOME_MORE_STEP = 100

/** The last slide a list shows, by the keys slides are sorted on. */
export type DeckAfter = Readonly<{
  /** When it was published, in seconds. */
  at: number
  handle: string
  slug: string
}>

/**
 * The query that asks for up to `shown` slides after `after`, and one more,
 * which only tells whether the list goes on past them.
 */
export const deckMoreQuery = (
  { at, handle, slug }: DeckAfter,
  shown: number,
): string =>
  `?${new URLSearchParams({ at: String(at), handle, slug, limit: String(shown + 1) })}`

/**
 * What came, cut to the cards a list shows, and whether more stand after
 * them: the list asked for one card more than it shows.
 */
export const takeShown = <T>(
  came: readonly T[],
  shown: number,
): Readonly<{ cards: readonly T[]; more: boolean }> => ({
  cards: came.slice(0, shown),
  more: came.length > shown,
})

/** The sort keys of a slide card, which ask for the slides after it. */
export const deckAfterOf = (
  deck: Readonly<{ publishedAt: string; handle: string; slug: string }>,
): DeckAfter => ({
  at: Date.parse(deck.publishedAt) / 1000,
  handle: deck.handle,
  slug: deck.slug,
})
