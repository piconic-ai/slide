import { routeOf } from '@/zero/shared'
import { dayKey } from '../share/dates'
import { sharePath } from '../share/path'
import type { ListedSlide } from '../site/listed-slide'
import type { Availability } from './availability'
import { isStickyColor, STICKY_COLORS, type StickyColor } from './note-rules'
import { noteSays, searchedWords } from './search'

/** What a list shows of the slide of a note: nothing of one nobody can read. */
export type Look =
  | { kind: 'closed' }
  | {
      kind: 'open'
      slide: ListedSlide
      /** What it is here; null for one that a community listed from another site. */
      deckId: string | null
    }

export type ListNote = {
  id: string
  page: number | null
  note: string
  color: StickyColor
  marked: boolean
  createdAt: number
  look: Look
  slide: Availability
} & ({ deckId: string } | { externalUrl: string })
/** What a note is on: the same for the notes of one slide. */
export const groupKey = (row: ListNote) =>
  'deckId' in row ? 'deck:' + row.deckId : 'external:' + row.externalUrl
export type ListQuery = {
  arrange: 'slide' | 'newest' | 'oldest' | 'color'
  words: string
  color: StickyColor | null
}

export function parseListQuery(raw: {
  arrange?: string
  q?: string
  color?: string
}): ListQuery {
  const { arrange, q, color } = raw
  return {
    arrange:
      arrange === 'newest' || arrange === 'oldest' || arrange === 'color'
        ? arrange
        : 'slide',
    words: searchedWords(q),
    color: isStickyColor(color) ? color : null,
  }
}

export const NOTES_PATH = routeOf('GET /my/sticky-notes')
export function listPath(query: ListQuery) {
  const params: Record<string, string> = {}
  if (query.arrange !== 'slide') params.arrange = query.arrange
  if (query.words) params.q = query.words
  if (query.color) params.color = query.color
  return routeOf('GET /my/sticky-notes', { query: params })
}

export function filterNotes<T extends ListNote>(
  notes: readonly T[],
  query: ListQuery,
) {
  const says = noteSays(query.words)
  return notes.filter(
    (note) => (!query.color || note.color === query.color) && says(note),
  )
}

export const notePath = (
  slide: Extract<Availability, { kind: 'readable' }>,
  page: number | null,
) =>
  'path' in slide
    ? slide.path
    : sharePath(slide.handle, slide.slug, page ?? undefined)

function slideGroups(rows: readonly ListNote[]) {
  const groups = new Map<string, ListNote[]>()
  for (const row of rows) {
    const group = groups.get(groupKey(row))
    if (group) group.push(row)
    else groups.set(groupKey(row), [row])
  }
  return Array.from(groups.values(), (notes) => {
    const latest = notes.reduce((a, b) =>
      b.createdAt > a.createdAt || (b.createdAt === a.createdAt && b.id < a.id)
        ? b
        : a,
    )
    notes.sort(
      (a, b) =>
        (a.page ?? 0) - (b.page ?? 0) ||
        a.createdAt - b.createdAt ||
        a.id.localeCompare(b.id),
    )
    return { latest, notes }
  }).sort(
    (a, b) =>
      b.latest.createdAt - a.latest.createdAt ||
      groupKey(a.latest).localeCompare(groupKey(b.latest)),
  )
}

export type Section<Key> = { key: Key; notes: ListNote[] }
export type SlideArrangement = {
  kind: 'slide'
  groups: ReturnType<typeof slideGroups>
}
export type Arrangement =
  | SlideArrangement
  | { kind: 'color'; sections: Section<StickyColor>[] }
  | { kind: 'newest' | 'oldest'; sections: Section<string>[] }

export function arrangeNotes(
  notes: readonly ListNote[],
  arrange: 'slide',
): SlideArrangement
export function arrangeNotes(
  notes: readonly ListNote[],
  arrange: ListQuery['arrange'],
): Arrangement
export function arrangeNotes(
  notes: readonly ListNote[],
  arrange: ListQuery['arrange'],
): Arrangement {
  if (arrange === 'slide') return { kind: arrange, groups: slideGroups(notes) }
  const ordered = [...notes].sort(
    (a, b) =>
      (arrange === 'oldest'
        ? a.createdAt - b.createdAt
        : b.createdAt - a.createdAt) || a.id.localeCompare(b.id),
  )
  if (arrange === 'color') {
    const sections = STICKY_COLORS.flatMap((key) => {
      const notes = ordered.filter((note) => note.color === key)
      return notes.length ? [{ key, notes }] : []
    })
    return { kind: arrange, sections }
  }
  const days = new Map<string, ListNote[]>()
  for (const note of ordered) {
    const key = dayKey(note.createdAt * 1000)
    const day = days.get(key)
    if (day) day.push(note)
    else days.set(key, [note])
  }
  return {
    kind: arrange,
    sections: Array.from(days, ([key, notes]) => ({ key, notes })),
  }
}

/** The URL the copied text points at: the page's shared URL, or the external slide's. */
export function copyUrl(row: ListNote, slide: Parameters<typeof notePath>[0]) {
  if ('externalUrl' in row) return row.externalUrl
  return notePath(slide, row.page === 1 ? null : row.page)
}
