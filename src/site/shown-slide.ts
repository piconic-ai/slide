import { externalDocumentPath } from '../communities/external-document'
import { initialOf } from '../communities/logo'
import type { CoverOf } from '../covers/small-cover-path'
import type { DeckSlug } from '../decks/deck-id'
import { coloursOf, type SlideColours } from '../decks/slide-colours'
import { normalizedUrlOf } from '../links/normalize'
import type { Handle } from '../share/handle'
import { listedSlidePath, type ListedSource } from '../share/listed-source'
import type { Lang } from './i18n'

/** Whose face stands on the cover of a slide (F03-AC301). */
export type CoverAuthor = Readonly<{
  /** The first letter of their name, under their picture. */
  initial: string
  /** Null for somebody who has none, or no account here. */
  avatarUrl: string | null
}>

/** What the page of a slide and the lists call its author, who may have chosen no name. */
export const speakerOf = (
  deck: Readonly<{ authorName: string | null; handle: string }>,
) => deck.authorName || `@${deck.handle}`

/** By their name, or the handle of one who has chosen none. */
export const coverAuthorOf = (
  name: string,
  avatarUrl: string | null,
): CoverAuthor => ({ initial: initialOf(name), avatarUrl })

/** A slide as a poster or a list shows it (DESIGN.md, "ポスター" and "一覧"). */
export type ShownSlide = Readonly<{
  title: string
  /** Who spoke, by the name that the page of the slide begins with; null for nobody. */
  speaker: string | null
  /** Left out for nobody, and in a list that says elsewhere whose slides it has. */
  author?: CoverAuthor
  /**
   * The event under that name there: null for none, and empty where the list knows only
   * that there is one. It has its place on the way to the page all the same.
   */
  event: string | null
  href: string
  /** What its small cover is made from; null for its title alone. */
  cover: CoverOf | null
  /** Whether the cover is a picture of the author's own, not of the slide. */
  ownCover: boolean
  colours: SlideColours
  /** The title in the reader's language, where a translation of it is kept. */
  translated?: string
}>

/** What is kept of the slides in a list, in a reader's language, by their version. */
export type KeptSlides = Readonly<{
  language: Lang
  titles: ReadonlyMap<string, string>
  /** The versions whose covers are there in it. */
  covers: ReadonlySet<string>
  /** The names of their events, as the pages of the slides have them (F50-AC313). */
  events: ReadonlyMap<string, string>
}>

/** A slide of a list with what is kept for its reader, if anything (F53-AC18, F50-AC300). */
export function inLanguage<
  T extends Pick<ShownSlide, 'cover'> & Partial<Pick<ShownSlide, 'event'>>,
>(slide: T, kept: KeptSlides | undefined): T & Pick<ShownSlide, 'translated'> {
  if (!kept) return slide
  const { cover } = slide
  const event = kept.events.get(slide.event ?? '')
  const named = event === undefined ? slide : { ...slide, event }
  if (cover?.kind !== 'deployment') return named
  const translated = kept.titles.get(cover.id)
  const titled = translated === undefined ? named : { ...named, translated }
  return kept.covers.has(cover.id)
    ? { ...titled, cover: { ...cover, language: kept.language } }
    : titled
}

/** A slide of an author here, kept here or on another site. */
export type ShownDeck = Readonly<{
  deckId: string
  handle: Handle
  /** The name its author chose; null before they chose one. */
  authorName: string | null
  /** Where their picture is; left out by a list that does not show their face. */
  avatarUrl?: string | null
  slug: DeckSlug
  title: string | null
  /** What its author chose, if anything. */
  colours: SlideColours | null
  /** The event that its page names, if any. A list that has none tells it by itself. */
  firstEventId?: number | null
}> &
  ListedSource

/** What a list is of. Its ID is null while no slide of an author here is linked to it. */
export type ListedEvent = Readonly<{ id: number | null; name: string }>

/** The page of a slide names the first event of all, which a list may not be of. */
function eventOf(first: number | null | undefined, listed: ListedEvent | null) {
  if (first === null || first === undefined) return null
  return listed?.id === first ? listed.name : ''
}

export const shownDeck = (
  deck: ShownDeck,
  event: ListedEvent | null = null,
): ShownSlide => ({
  title: deck.title ?? deck.slug,
  speaker: speakerOf(deck),
  author:
    deck.avatarUrl === undefined
      ? undefined
      : coverAuthorOf(deck.authorName || deck.handle, deck.avatarUrl),
  event: eventOf(deck.firstEventId, event),
  href: listedSlidePath(deck),
  cover:
    deck.deploymentId === null
      ? null
      : { kind: 'deployment', id: deck.deploymentId },
  ownCover: deck.coverPath !== null,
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
  author: talk.presenter ? coverAuthorOf(talk.presenter, null) : undefined,
  event: event?.name ?? null,
  href: externalDocumentPath(talk.url),
  cover: { kind: 'external-talk', id: talk.id },
  ownCover: false,
  colours: coloursOf(normalizedUrlOf(talk.url)),
})
