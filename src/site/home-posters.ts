import { externalDocumentPath } from '../communities/external-document'
import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from '../share/handle'
import { listedSlidePath, type ListedSource } from '../share/listed-source'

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
    eventId: number | null
    communityId: number | null
    decks: readonly (Readonly<{
      handle: Handle
      slug: DeckSlug
      title: string | null
    }> &
      ListedSource)[]
    /** What a community listed from other sites. */
    talks: readonly Readonly<{ id: number; title: string; url: string }>[]
  }>

export const byNewest = (a: GatheringAfter, b: GatheringAfter) =>
  b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** What the small cover of a slide is made from; null for its title alone. */
export type PosterCover =
  | Readonly<{ kind: 'deployment'; id: string }>
  | Readonly<{ kind: 'external-talk'; id: number }>
  | null

/** A poster is the name of a gathering and the covers of its slides (F44-AC37). */
export type Poster = Readonly<{
  title: string
  href: string
  slides: readonly Readonly<{
    title: string
    href: string
    cover: PosterCover
  }>[]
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
  href,
  slides: [
    ...decks.map((deck) => ({
      title: deck.title ?? deck.slug,
      href: listedSlidePath(deck),
      cover:
        deck.deploymentId === null
          ? null
          : { kind: 'deployment' as const, id: deck.deploymentId },
    })),
    ...talks.map((talk) => ({
      title: talk.title,
      href: externalDocumentPath(talk.url),
      cover: { kind: 'external-talk' as const, id: talk.id },
    })),
  ],
})
