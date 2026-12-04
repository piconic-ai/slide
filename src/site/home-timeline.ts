/**
 * The top page's one timeline (F44): how many slides it shows first, where
 * its carousels stand among them, and where each slide of the "following"
 * tab comes from. This file reaches the browser, so it holds no parser and
 * reads nothing; the server reads the same constants.
 */
import { deckAfterOf, deckMoreQuery, firstQuery } from './home-more'
import type { CommunityColor } from './cover-pattern'

/** How many slides the timeline shows first (F44-AC12). */
export const HOME_TIMELINE_FIRST = 12

/**
 * How many slides the first HTML of "all" carries (F44-AC35): the whole
 * first display, so the client only asks whether more stand after them.
 */
export const HOME_SSR_CARDS = HOME_TIMELINE_FIRST

/** How many covers of a list load at once, before they are scrolled near. */
const EAGER_COVERS = 2

/**
 * How a slide's cover is read, by its place in the list: the first, which
 * is the largest image the page shows first, ahead of the scripts; the next
 * at once; the rest when they come near the screen.
 */
export type CoverLoading = 'first' | 'eager' | 'lazy'

export const coverLoading = (index: number): CoverLoading =>
  index === 0 ? 'first' : index < EAGER_COVERS ? 'eager' : 'lazy'

/** The first client request continues after the last card already in the HTML. */
export function timelineInitialQuery(
  initial:
    | readonly { publishedAt: string; handle: string; slug: string }[]
    | undefined,
) {
  if (!initial?.length) return firstQuery(HOME_TIMELINE_FIRST)
  const last = initial[initial.length - 1]!
  return deckMoreQuery(deckAfterOf(last), HOME_TIMELINE_FIRST - initial.length)
}

/** An incomplete SSR row means the public list has already ended. */
export function initialTimelineReply<T>(
  initial: readonly T[] | undefined,
  signedOut: boolean,
): T[] | null | undefined {
  if (signedOut) return null
  return initial && initial.length < HOME_SSR_CARDS ? [] : undefined
}

/** How many cards a discovery carousel holds. */
export const HOME_CAROUSEL_SHOWN = 12

/** First-page slide positions, in display order when multiple rows fall at the end. */
const CAROUSELS = [
  { kind: 'gatherings', after: 2 },
  { kind: 'people', after: 4 },
  { kind: 'communities', after: 10 },
] as const
export type CarouselKind = (typeof CAROUSELS)[number]['kind']

/** One place of the timeline: a slide, or a carousel between slides. */
export type TimelineItem<Deck> =
  | Readonly<{ kind: 'deck'; deck: Deck }>
  | Readonly<{ kind: 'carousel'; carousel: CarouselKind }>

/**
 * The timeline's items: the slides of the first reading with each carousel
 * that has something to show set in at its place, then the slides "show
 * more" added, which never take a carousel (F44-AC16). A carousel whose
 * place is past the last slide that came stands after that slide,
 * even when there are no slides at all (F44-AC15).
 */
export const timelineItems = <Deck>(
  first: readonly Deck[],
  added: readonly Deck[],
  present: Readonly<Record<CarouselKind, boolean>>,
): readonly TimelineItem<Deck>[] => {
  const shown = CAROUSELS.filter(({ kind }) => present[kind])
  const carousel = (kind: CarouselKind): TimelineItem<Deck> => ({
    kind: 'carousel',
    carousel: kind,
  })
  const items: TimelineItem<Deck>[] = []
  first.forEach((deck, index) => {
    items.push({ kind: 'deck', deck })
    for (const { kind, after } of shown)
      if (after === index + 1) items.push(carousel(kind))
  })
  // The carousels whose place is past the last slide that came.
  for (const { kind, after } of shown)
    if (after > first.length) items.push(carousel(kind))
  for (const deck of added) items.push({ kind: 'deck', deck })
  return items
}

/** The community a slide reached the reader through. */
export type SourceCommunity = Readonly<{
  name: string
  href: string
  color: CommunityColor
}>

/** Where a slide of the "following" tab comes from (F44-AC7). */
export type DeckSource =
  | Readonly<{ kind: 'person' }>
  | (Readonly<{ kind: 'community' }> & SourceCommunity)

/**
 * The source a slide of the "following" tab is shown with: the community it
 * is in when it is in one the reader follows, even when its author is
 * followed too, as the author already stands on the card; otherwise the
 * followed author. Null for a slide that is neither, which the list never
 * reads.
 */
export const sourceOf = (
  via: Readonly<{ person: boolean; community: SourceCommunity | null }>,
): DeckSource | null => {
  if (via.community !== null) return { kind: 'community', ...via.community }
  return via.person ? { kind: 'person' } : null
}

/**
 * What a carousel's place shows: its carousel, an empty place of its height
 * while the carousel data is on its way, or nothing.
 */
export type CarouselPlace = 'shown' | 'held' | 'none'

/**
 * The place of a carousel of "all": held from the first HTML until the
 * carousel data comes (F44-AC36), then its carousel, or nothing when it
 * has no card to show (F44-AC23) or the data could not be read. Only the
 * "all" timeline that came with its first slides has carousels.
 */
export const carouselPlace = (
  kind: CarouselKind,
  timeline: Readonly<{ carousels: boolean; failed: boolean }>,
  discover:
    | Readonly<
        Record<'people' | 'communities', readonly unknown[]> & {
          gatherings?: readonly unknown[]
        }
      >
    | undefined,
): CarouselPlace => {
  if (!timeline.carousels) return 'none'
  if (discover === undefined) return timeline.failed ? 'none' : 'held'
  return (discover[kind] ?? []).length > 0 ? 'shown' : 'none'
}

const EVERY_CAROUSEL: Readonly<Record<CarouselKind, true>> = {
  gatherings: true,
  people: true,
  communities: true,
}

/** A slide of the first display, with how its cover is read. */
export type TimelineEntry<Deck> = Readonly<{ deck: Deck; cover: CoverLoading }>

/**
 * The first slides cut where the carousels stand, in their order
 * (gatherings, people, communities): the slides before each carousel, then
 * those after the last. Every carousel has its place here, so the page can
 * hold it before the carousels' contents come (F44-AC15); one that comes
 * with nothing gives its place up (F44-AC23).
 */
export const timelineSegments = <Deck>(
  first: readonly Deck[],
): readonly [
  readonly TimelineEntry<Deck>[],
  readonly TimelineEntry<Deck>[],
  readonly TimelineEntry<Deck>[],
  readonly TimelineEntry<Deck>[],
] => {
  const groups: TimelineEntry<Deck>[][] = [[]]
  let index = 0
  for (const item of timelineItems(first, [], EVERY_CAROUSEL)) {
    if (item.kind === 'carousel') groups.push([])
    else groups.at(-1)!.push({ deck: item.deck, cover: coverLoading(index++) })
  }
  const [gatherings = [], people = [], communities = [], rest = []] = groups
  return [gatherings, people, communities, rest]
}
