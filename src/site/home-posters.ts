import { nameWidth } from './name-width'
import {
  shownDeck,
  shownTalk,
  type ShownDeck,
  type ShownSlide,
  type ShownTalk,
} from './shown-slide'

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
    /** Whether it is one that the slides of authors here name, and no other link. */
    isEvent: boolean
    href: string
    decks: readonly ShownDeck[]
    /** What a community listed from other sites. */
    talks: readonly ShownTalk[]
  }>

export const byNewest = (a: GatheringAfter, b: GatheringAfter) =>
  b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** A poster is the name of a gathering and the covers of its slides (F44-AC37). */
export type Poster = Readonly<{
  title: string
  /** How wide the title is, in ems. */
  width: number
  href: string
  slides: readonly ShownSlide[]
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
  isEvent,
  decks,
  talks,
}: Pick<
  Gathering,
  'title' | 'href' | 'isEvent' | 'decks' | 'talks'
>): Poster => ({
  title,
  width: nameWidth(title),
  href,
  slides: [
    ...decks.map((deck) => shownDeck(deck, isEvent ? title : null)),
    // A community lists slides from elsewhere at one of its events.
    ...talks.map((talk) => shownTalk(talk, title)),
  ],
})
