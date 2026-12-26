import { externalDocumentPath } from '../communities/external-document'
import type { CoverOf } from '../covers/small-cover-path'
import { coloursOf, type SlideColours } from '../decks/slide-colours'
import { normalizedUrlOf } from '../links/normalize'
import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from '../share/handle'
import { listedSlidePath, type ListedSource } from '../share/listed-source'
import { nameWidth } from './name-width'

/** How many posters the top page shows first, and adds at a time (F44-AC39). */
export const HOME_POSTERS_FIRST = 5
export const HOME_POSTERS_STEP = 10

/** The place of a gathering among the newest ones. */
export type GatheringAfter = Readonly<{
  /** When its page first had what it needs to show, in seconds. */
  at: number
  /** What its slides are gathered by. */
  key: string
}>

/** A gathering whose page readers can open, with the slides one of them sees. */
export type Gathering = GatheringAfter &
  Readonly<{
    title: string
    href: string
    decks: readonly (Readonly<{
      deckId: string
      handle: Handle
      slug: DeckSlug
      title: string | null
      /** What its author chose, if anything. */
      colours: SlideColours | null
    }> &
      ListedSource)[]
    /** What a community listed from other sites. */
    talks: readonly Readonly<{ id: number; title: string; url: string }>[]
  }>

export const byNewest = (a: GatheringAfter, b: GatheringAfter) =>
  b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** A slide as a poster shows it. */
export type PosterSlide = Readonly<{
  title: string
  href: string
  /** What its small cover is made from; null for its title alone. */
  cover: CoverOf | null
  colours: SlideColours
}>

/** A poster is the name of a gathering and the covers of its slides (F44-AC37). */
export type Poster = Readonly<{
  title: string
  /** How wide the title is, in ems. */
  width: number
  href: string
  slides: readonly PosterSlide[]
}>

export type Posters = Readonly<{
  posters: readonly Poster[]
  /** Where the next ones begin; null when there are none. */
  next: GatheringAfter | null
}>

/** Its slides stand in the order of the page of the gathering. */
export const posterOf = ({
  title,
  href,
  decks,
  talks,
}: Pick<Gathering, 'title' | 'href' | 'decks' | 'talks'>): Poster => ({
  title,
  width: nameWidth(title),
  href,
  slides: [
    ...decks.map((deck): PosterSlide => ({
      title: deck.title ?? deck.slug,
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
    })),
    ...talks.map((talk): PosterSlide => ({
      title: talk.title,
      href: externalDocumentPath(talk.url),
      cover: { kind: 'external-talk', id: talk.id },
      colours: coloursOf(normalizedUrlOf(talk.url)),
    })),
  ],
})
