/**
 * "New slides" on the top page (F44-AC42 to F44-AC44): what a card holds, how
 * many come first, and how the list goes on. This file reaches the browser, so
 * it reads nothing.
 */
import type { CoverOf } from '../covers/small-cover-path'
import type { SlideColours } from '../decks/slide-colours'
import type { CoverAuthor } from './shown-slide'
import {
  deckAfterOf,
  deckMoreQuery,
  HOME_MORE_STEP,
  takeShown,
} from './home-more'

/** One row of the widest screen; a narrower one shows fewer of them at first. */
export const HOME_SLIDES_FIRST = 5

/**
 * How many a press of "show more" asks for: with the first ones that a narrower
 * screen kept hidden until then, it adds 100 at most (F44-AC13).
 */
export const HOME_SLIDES_STEP = HOME_MORE_STEP - HOME_SLIDES_FIRST

/** A slide as the list shows it. */
export type HomeSlide = Readonly<{
  name: string
  href: string
  /** What its page begins with, as in `ShownSlide`. */
  speaker: string | null
  event: string | null
  author: CoverAuthor
  authorName: string
  authorHref: string
  /** With the time it was published, the keys the list is sorted on. */
  handle: string
  slug: string
  /** ISO 8601. */
  publishedAt: string
  /** What its small cover is made from; null shows its title alone. */
  cover: Extract<CoverOf, { kind: 'deployment' }> | null
  /** Whether that is a picture of the author's own, and not of the slide. */
  ownCover: boolean
  colours: SlideColours
  previewPages: readonly string[]
  /** As in `ShownSlide`. */
  translated?: string
  /** Whether its author lets readers have it translated; left out if unasked. */
  translationAllowed?: boolean
}>

/** What the list holds of an answer before one came. */
export const NOT_ASKED: HomeSlide[] = []

/** What "show more" put after the first slides, and where the next ones begin. */
export type MoreSlides = Readonly<{
  added: readonly Readonly<{ query: string; slides: readonly HomeSlide[] }>[]
  /** The request for those after the last; null when there are none. */
  next: string | null
}>

const nextOf = (last: HomeSlide | undefined, more: boolean) =>
  more && last ? deckMoreQuery(deckAfterOf(last), HOME_SLIDES_STEP) : null

/** The list as the page brings it: its first slides, and whether it goes on. */
export const firstSlides = (
  first: readonly HomeSlide[],
  more: boolean,
): MoreSlides => ({ added: [], next: nextOf(first.at(-1), more) })

/**
 * The list once the answer to `query` came. A slide that already stands on the
 * page, on a poster or in the list, is left out (F44-AC43). A query may be
 * answered twice, a kept answer first and then a fresh one: the second takes
 * the place of the first.
 */
export function receiveSlides(
  list: MoreSlides,
  query: string,
  came: readonly HomeSlide[],
  stands: (href: string) => boolean,
): MoreSlides {
  const { cards, more } = takeShown(came, HOME_SLIDES_STEP)
  const slides = cards.filter(({ href }) => !stands(href))
  return {
    added: [
      ...list.added.filter((added) => added.query !== query),
      { query, slides },
    ],
    next: nextOf(cards.at(-1), more),
  }
}
