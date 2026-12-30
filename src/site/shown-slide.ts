import { externalDocumentPath } from '../communities/external-document'
import type { CoverOf } from '../covers/small-cover-path'
import type { DeckSlug } from '../decks/deck-id'
import { coloursOf, type SlideColours } from '../decks/slide-colours'
import { normalizedUrlOf } from '../links/normalize'
import type { Handle } from '../share/handle'
import { listedSlidePath, type ListedSource } from '../share/listed-source'

/** A slide as a poster or a list shows it (DESIGN.md, "ポスター" and "一覧"). */
export type ShownSlide = Readonly<{
  title: string
  /** Who spoke, by the name that the page of the slide begins with; null for nobody. */
  speaker: string | null
  /** The event under that name there; null for none, or where the list does not know. */
  event: string | null
  href: string
  /** What its small cover is made from; null for its title alone. */
  cover: CoverOf | null
  colours: SlideColours
}>

/** A slide of an author here, kept here or on another site. */
export type ShownDeck = Readonly<{
  deckId: string
  handle: Handle
  /** The name its author chose; null before they chose one. */
  authorName: string | null
  slug: DeckSlug
  title: string | null
  /** What its author chose, if anything. */
  colours: SlideColours | null
  /** The event that its page names, where a list is of one; see `ListedEvent`. */
  firstEventId?: number | null
}> &
  ListedSource

/** What a list is of. Its ID is null while no slide of an author here is linked to it. */
export type ListedEvent = Readonly<{ id: number | null; name: string }>

export const shownDeck = (
  deck: ShownDeck,
  event: ListedEvent | null = null,
): ShownSlide => ({
  title: deck.title ?? deck.slug,
  speaker: deck.authorName ?? `@${deck.handle}`,
  // Its page names the first that it was linked to, which may be another one.
  event:
    event !== null && event.id !== null && event.id === deck.firstEventId
      ? event.name
      : null,
  href: listedSlidePath(deck),
  cover:
    deck.deploymentId === null
      ? null
      : { kind: 'deployment', id: deck.deploymentId },
  // Without a choice, one on another site has its colours whoever lists it
  // (F52-AC4).
  colours:
    deck.colours ??
    coloursOf(deck.deploymentId === null ? deck.externalUrl : deck.deckId),
})

/** What a community listed from another site. */
export type ShownTalk = Readonly<{
  id: number
  title: string
  url: string
  /** Empty for nobody. */
  presenter: string
}>

export const shownTalk = (
  talk: ShownTalk,
  event: ListedEvent | null = null,
): ShownSlide => ({
  title: talk.title,
  speaker: talk.presenter || null,
  event: event?.name ?? null,
  href: externalDocumentPath(talk.url),
  cover: { kind: 'external-talk', id: talk.id },
  colours: coloursOf(normalizedUrlOf(talk.url)),
})
