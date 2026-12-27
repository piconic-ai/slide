import type { PresentedAt } from '../events/store'
import { dayKey } from '../share/dates'
import type { Handle } from '../share/handle'
import type { ListedSlide } from '../site/listed-slide'
import { groupKey, type ListNote } from '../sticky-notes/list'
import { noteSays } from '../sticky-notes/search'
import type { ActivityQuery, Kind } from './query'

/** A slide of one's own that everybody can see now. */
export type PublishedSlide = Readonly<{
  deckId: string
  /** When it was published for the first time, in seconds. */
  at: number
  /** The same of its article; null for none, and where nobody kept when. */
  articleAt: number | null
  handle: Handle
  slide: ListedSlide
}>

export type Followed = Readonly<{
  kind: 'person' | 'community'
  at: number
  name: string
  handle: Handle
  /** Their picture or its logo. */
  picture: string | null
}>

/** What one did, and nobody else sees (F54-AC2). */
export type Deeds = Readonly<{
  notes: readonly ListNote[]
  slides: readonly PublishedSlide[]
  follows: readonly Followed[]
}>

/** The notes of one day on one slide, as they were stuck. */
export type NotedSlide = Readonly<{
  did: 'noted'
  at: number
  notes: readonly [ListNote, ...ListNote[]]
}>
export type DaySlide =
  | NotedSlide
  | Readonly<{ did: 'published' | 'wrote'; at: number; of: PublishedSlide }>

export type Day = Readonly<{
  /** In Japan, as 2026-12-27. */
  key: string
  slides: readonly DaySlide[]
  follows: readonly Followed[]
}>

/** Whether any of some texts has the words in it, in capitals or not. */
const saying = (words: string) => {
  const sought = words.toLowerCase()
  return (...texts: readonly string[]) =>
    texts.some((text) => text.toLowerCase().includes(sought))
}

/** Which of the deeds a query asks for (F54-AC8, F54-AC11). */
function narrowed(
  { notes, slides, follows }: Deeds,
  { kind, words }: ActivityQuery,
) {
  const has = saying(words)
  const asked = (...kinds: readonly Kind[]) =>
    kind === 'all' || kinds.includes(kind)
  const own = slides.filter(({ handle, slide }) =>
    has(slide.title, slide.under?.name ?? '', '@' + handle),
  )
  return {
    notes: asked('notes', 'marked')
      ? notes
          .filter((note) => kind !== 'marked' || note.marked)
          .filter(noteSays(words))
      : [],
    published: asked('slides') ? own : [],
    wrote: asked('articles') ? own : [],
    follows: asked('follows')
      ? follows.filter(({ name, handle }) => has(name, '@' + handle))
      : [],
  }
}

const dayOf = ({ at }: Readonly<{ at: number }>) => dayKey(at * 1000)
const byTime = <T extends Readonly<{ at: number }>>(a: T, b: T) => a.at - b.at

/** The notes of each day on each slide, once each (F54-AC5). */
function notedSlides(notes: readonly ListNote[]): NotedSlide[] {
  const inTurn = notes.toSorted(
    (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
  )
  const groups = Map.groupBy(
    inTurn,
    (note) => dayKey(note.createdAt * 1000) + ' ' + groupKey(note),
  )
  return Array.from(groups.values(), ([first, ...rest]) => ({
    did: 'noted',
    at: first!.createdAt,
    notes: [first!, ...rest],
  }))
}

/**
 * What the query asks for by the day it was done on, the newest day first, and
 * what was done on one day in its turn, as the talks of an evening (F54-AC3).
 */
export function daysOf(deeds: Deeds, query: ActivityQuery): Day[] {
  const { notes, published, wrote, follows } = narrowed(deeds, query)
  const slides = [
    ...notedSlides(notes),
    ...published.map((of): DaySlide => ({ did: 'published', at: of.at, of })),
    ...wrote.flatMap((of): DaySlide[] =>
      of.articleAt === null ? [] : [{ did: 'wrote', at: of.articleAt, of }],
    ),
  ]
  const slidesOf = Map.groupBy(slides.toSorted(byTime), dayOf)
  const followsOf = Map.groupBy(follows.toSorted(byTime), dayOf)
  return [...new Set([...slidesOf.keys(), ...followsOf.keys()])]
    .toSorted()
    .reverse()
    .map((key) => ({
      key,
      slides: slidesOf.get(key) ?? [],
      follows: followsOf.get(key) ?? [],
    }))
}

/** Some of the days, after one that is shown already, and whether others follow. */
export function takeDays(days: readonly Day[], most: number, after?: string) {
  const rest =
    after === undefined ? days : days.filter(({ key }) => key < after)
  return { days: rest.slice(0, most), more: rest.length > most }
}

/**
 * Where most of the slides that were noted on each day had been presented
 * (F54-AC4). Of two with as many, it is the one whose slide was noted first. A
 * slide that nobody can read any more counts for none.
 */
export function gatheringsByDay(
  notes: readonly ListNote[],
  presentedAt: ReadonlyMap<string, PresentedAt>,
): ReadonlyMap<string, PresentedAt> {
  const placed = notedSlides(notes)
    .toSorted(byTime)
    .flatMap((slide) => {
      const [{ look }] = slide.notes
      const deckId = look.kind === 'open' ? look.deckId : null
      const place = deckId === null ? undefined : presentedAt.get(deckId)
      return place ? [{ at: slide.at, place }] : []
    })
  return new Map(
    Array.from(Map.groupBy(placed, dayOf), ([day, slides]) => {
      const groups = [...Map.groupBy(slides, ({ place }) => place.url).values()]
      const most = Math.max(...groups.map((group) => group.length))
      return [day, groups.find((group) => group.length === most)![0]!.place]
    }),
  )
}
