import { z } from 'zod'
import { SLIDE_COLOURS, coloursOf } from '../decks/slide-colours'
import type { Place, PresentedAt } from '../events/store'
import { eventPagePath } from '../links/link-address'
import { dayParts } from '../share/dates'
import { profilePath } from '../share/path'
import { LANGS, type Lang } from '../site/i18n'
import { firstEventOf, type ListedSlide } from '../site/listed-slide'
import { type KeptSlides, inLanguage } from '../site/shown-slide'
import { type KeptWords, shownWords } from '../translations/shown-words'
import { groupKey, notePath, type ListNote } from '../sticky-notes/list'
import { TO_NOTES } from '../sticky-notes/notes-tab'
import type { Day, DaySlide, Followed } from './activity'
import type { ActivityQuery } from './query'

const memoSchema = z.strictObject({
  id: z.string(),
  text: z.string(),
  marked: z.boolean(),
})
const slideSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('open'),
    speaker: z.string().nullable(),
    event: z.string().nullable(),
    href: z.string(),
    title: z.string(),
    translated: z.string().optional(),
    cover: z
      .union([
        z.strictObject({
          kind: z.literal('deployment'),
          id: z.string(),
          language: z.enum(LANGS).optional(),
        }),
        z.strictObject({ kind: z.literal('external-talk'), id: z.number() }),
      ])
      .nullable(),
    ownCover: z.boolean(),
    previewPages: z.array(z.string()),
  }),
  z.strictObject({
    kind: z.literal('gone'),
    title: z.string(),
    author: z.string(),
  }),
  z.strictObject({ kind: z.literal('hidden') }),
])
/** What stands under a cover: a disc for each note, what they say, or what was done. */
const underSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('count'), notes: z.array(z.string()) }),
  z.strictObject({ kind: z.literal('memos'), memos: z.array(memoSchema) }),
  z.strictObject({ kind: z.literal('published') }),
  z.strictObject({ kind: z.literal('wrote') }),
])

/**
 * A day as the page draws it, with the page and when more days are asked for
 * (F54-AC13): the browser draws both, by components/ActivityDays.tsx.
 */
export const dayViewSchema = z.strictObject({
  key: z.string(),
  date: z.strictObject({
    before: z.string(),
    day: z.string(),
    after: z.string(),
  }),
  place: z
    .strictObject({
      name: z.string(),
      original: z.string().optional(),
      href: z.string(),
    })
    .nullable(),
  slides: z.array(
    z.strictObject({
      key: z.string(),
      colours: z.enum(SLIDE_COLOURS),
      slide: slideSchema,
      under: underSchema,
    }),
  ),
  follows: z.array(
    z.strictObject({
      kind: z.enum(['person', 'community']),
      name: z.string(),
      /** What a community is called itself, where its reader is shown another name. */
      original: z.string().optional(),
      href: z.string(),
      picture: z.string().nullable(),
    }),
  ),
})
export type DayView = z.infer<typeof dayViewSchema>
export type DaySlideView = DayView['slides'][number]
export type FollowedView = DayView['follows'][number]
export type MemoView = z.infer<typeof memoSchema>

/** Whether the notes are there to be read, and not only counted (F54-AC21). */
export const showsMemos = ({ kind, words }: ActivityQuery) =>
  kind === 'notes' || words !== ''

const openSlide = (
  {
    title,
    translated,
    speaker,
    event,
    cover,
    ownCover,
    previewPages,
  }: ListedSlide,
  href: string,
): DaySlideView['slide'] => ({
  kind: 'open',
  href,
  title,
  ...(translated !== undefined && { translated }),
  speaker,
  event,
  cover,
  ownCover,
  previewPages: [...previewPages],
})

/** The first of the pages that some notes are on; null for the slides as a whole. */
const firstPage = (notes: readonly ListNote[]) => {
  const pages = notes.flatMap(({ page }) => (page === null ? [] : [page]))
  return pages.length ? Math.min(...pages) : null
}

/** Where slides were presented, by their decks. */
type Events = ReadonlyMap<string, PresentedAt>

/** What is known of the slides besides the day. */
type Known = Readonly<{
  presentedAt: Events
  kept?: KeptSlides
  words?: KeptWords
}>

/** The slides that the covers of a day are of, with the events that they name. */
export const slidesOn = (day: Day, presentedAt: Events): ListedSlide[] =>
  day.slides.flatMap((shown) => {
    const event = (deckId: string) => firstEventOf(presentedAt.get(deckId))
    if (shown.did !== 'noted')
      return [{ ...shown.of.slide, event: event(shown.of.deckId) }]
    const { look } = shown.notes[0]
    if (look.kind !== 'open') return []
    return [{ ...look.slide, event: event(look.deckId ?? '') }]
  })

/** The slide of some notes: nothing of one that nobody can read (F54-AC14). */
function notedSlide(
  notes: readonly [ListNote, ...ListNote[]],
  { presentedAt, kept }: Known,
) {
  const [first] = notes
  const { slide, look } = first
  if (slide.kind === 'readable' && look.kind === 'open') {
    // Also of one that its author keeps on another site. What a community listed from
    // there was presented somewhere, by a name that only its page has.
    const event =
      look.deckId === null ? '' : firstEventOf(presentedAt.get(look.deckId))
    return openSlide(
      inLanguage({ ...look.slide, event }, kept),
      notePath(slide, firstPage(notes)) + TO_NOTES,
    )
  }
  return slide.kind === 'gone'
    ? {
        kind: slide.kind,
        title: slide.title,
        author: ('deckId' in first && slide.author ? '@' : '') + slide.author,
      }
    : { kind: 'hidden' as const }
}

function slideView(
  shown: DaySlide,
  memos: boolean,
  known: Known,
): DaySlideView {
  if (shown.did !== 'noted') {
    const { deckId, slide } = shown.of
    const event = firstEventOf(known.presentedAt.get(deckId))
    return {
      key: shown.did + ':' + deckId,
      colours: slide.colours,
      slide: openSlide(inLanguage({ ...slide, event }, known.kept), slide.href),
      under: { kind: shown.did },
    }
  }
  const { notes } = shown
  const [first] = notes
  return {
    // Not what the notes are on: an address may name slides that are hidden.
    key: 'noted:' + first.id,
    colours:
      first.look.kind === 'open'
        ? first.look.slide.colours
        : coloursOf(groupKey(first)),
    slide: notedSlide(notes, known),
    under: memos
      ? {
          kind: 'memos',
          memos: notes.map(({ id, note, marked }) => ({
            id,
            text: note,
            marked,
          })),
        }
      : { kind: 'count', notes: notes.map(({ id }) => id) },
  }
}

/** A name as the reader is shown it. */
const named = (name: string, words: KeptWords | undefined) => {
  const { text, original } = shownWords(name, words)
  return { name: text, ...(original !== undefined && { original }) }
}

const followView = (
  { kind, name, handle, picture }: Followed,
  words: KeptWords | undefined,
) => ({
  kind,
  // People are called what they call themselves.
  ...(kind === 'community' ? named(name, words) : { name }),
  href: profilePath(handle),
  picture,
})

export function dayView(
  day: Day,
  {
    place,
    memos,
    lang,
    now,
    ...known
  }: Known &
    Readonly<{
      place: Place | null
      memos: boolean
      lang: Lang
      /** In milliseconds. */
      now: number
    }>,
): DayView {
  return {
    key: day.key,
    date: dayParts(lang, Date.parse(day.key + 'T12:00:00+09:00'), now),
    place: place && {
      ...named(place.name, known.words),
      href: eventPagePath(place.url),
    },
    slides: day.slides.map((slide) => slideView(slide, memos, known)),
    follows: day.follows.map((one) => followView(one, known.words)),
  }
}
