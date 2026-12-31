import { type KeptWords, shownWords } from '../translations/shown-words'
import {
  type ListedEvent,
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
    /** What the pages of its slides call it; null for slides of several events. */
    event: ListedEvent | null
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
  /** What it is called itself, where its reader is shown another name (F50-AC308). */
  original?: string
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
  event,
  decks,
  talks,
}: Pick<
  Gathering,
  'title' | 'href' | 'event' | 'decks' | 'talks'
>): Poster => ({
  title,
  href,
  slides: [
    ...decks.map((deck) => shownDeck(deck, event)),
    ...talks.map((talk) => shownTalk(talk, event)),
  ],
})

/** A poster by the name that its reader is shown. */
export function posterInLanguage<P extends Pick<Poster, 'title'>>(
  poster: P,
  kept: KeptWords | undefined,
): P & Pick<Poster, 'original'> {
  const { text, original } = shownWords(poster.title, kept)
  return original === undefined ? poster : { ...poster, title: text, original }
}
