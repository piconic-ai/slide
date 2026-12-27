import { routeOf } from '@/zero/shared'
import type { CoverOf } from '../covers/small-cover-path'
import { sharePath } from '../share/path'
import type { Availability } from './availability'
import { isStickyColor, STICKY_COLORS, type StickyColor } from './note-rules'

/**
 * What a note is stuck on: the cover of its slides, null where only their title can
 * be shown, and nothing of slides that cannot be read.
 */
export type Look = { kind: 'closed' } | { kind: 'open'; cover: CoverOf | null }

/** How wide a cover of the list is shown (list.css), to choose its image by. */
export const NOTE_COVER_SIZES = [
  '(min-width: 1001px) min((100vw - 130px) / 3, 437px)',
  '(min-width: 641px) calc((100vw - 90px) / 2)',
  'calc(100vw - 36px)',
].join(', ')

export type ListNote = {
  id: string
  page: number | null
  note: string
  color: StickyColor
  createdAt: number
  look: Look
  slide: Availability
} & ({ deckId: string } | { externalUrl: string })
const groupKey = (row: ListNote) =>
  'deckId' in row ? 'deck:' + row.deckId : 'external:' + row.externalUrl
export type ListQuery = {
  arrange: 'slide' | 'newest' | 'oldest' | 'color'
  words: string
  color: StickyColor | null
}

export const MAX_SEARCH_CHARS = 100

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
    words: [...(q ?? '').trim()].slice(0, MAX_SEARCH_CHARS).join('').trimEnd(),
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
  const words = query.words.toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(words)
  return notes.filter(({ note, slide, color }) => {
    if (query.color && color !== query.color) return false
    if (matches(note)) return true
    if (slide.kind === 'hidden') return false
    // A handle is shown with its "@", so a word may carry it.
    const handle = (text: string) =>
      matches(text) || matches(text.replace(/^(?!@)/, '@'))
    return (
      matches(slide.title) ||
      handle(slide.author) ||
      ('handle' in slide && handle(slide.handle))
    )
  })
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

/**
 * The notes in the order that was asked for. By slide, the notes of one slide
 * stand together, page after page, and the slide with the newest note is first.
 */
export function arrangeNotes(
  notes: readonly ListNote[],
  arrange: ListQuery['arrange'],
): ListNote[] {
  if (arrange === 'slide')
    return slideGroups(notes).flatMap((group) => group.notes)
  const byTime = [...notes].sort(
    (a, b) =>
      (arrange === 'oldest'
        ? a.createdAt - b.createdAt
        : b.createdAt - a.createdAt) || a.id.localeCompare(b.id),
  )
  return arrange === 'color'
    ? byTime.sort(
        (a, b) =>
          STICKY_COLORS.indexOf(a.color) - STICKY_COLORS.indexOf(b.color),
      )
    : byTime
}

/** The URL the copied text points at: the page's shared URL, or the external slide's. */
export function copyUrl(row: ListNote, slide: Parameters<typeof notePath>[0]) {
  if ('externalUrl' in row) return row.externalUrl
  return notePath(slide, row.page === 1 ? null : row.page)
}
