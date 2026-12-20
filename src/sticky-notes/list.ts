import { routeOf } from '@/zero/shared'
import { coverShotPath, MAX_SHOT_PAGE, pageShotPath } from '../covers/shot'
import { coverUrl } from '../share/cover'
import { sharePath } from '../share/path'
import type { Availability } from './availability'
import { isStickyColor, STICKY_COLORS, type StickyColor } from './note-rules'

export type NoteImage = { kind: 'image'; url: string } | { kind: 'title' }
export type AuthorMark = { kind: 'picture'; url: string } | { kind: 'initial' }
export type Look =
  | { kind: 'closed' }
  | { kind: 'open'; cover: NoteImage; pageImage: NoteImage; author: AuthorMark }

export type LookInput =
  | { kind: 'gone' | 'hidden' }
  | { kind: 'external'; listingId: number | null }
  | {
      kind: 'deck'
      contentBase: URL | null
      deploymentId: string
      coverPath: string | null
      page: number | null
      avatarUrl: string | null
    }

export function noteLook(input: LookInput): Look {
  switch (input.kind) {
    case 'gone':
    case 'hidden':
      return { kind: 'closed' }
    case 'external': {
      const cover: NoteImage =
        input.listingId === null
          ? { kind: 'title' }
          : {
              kind: 'image',
              url: routeOf('GET /covers/external-talk/:id', {
                params: { id: String(input.listingId) },
              }),
            }
      return {
        kind: 'open',
        cover,
        pageImage: cover,
        author: { kind: 'initial' },
      }
    }
    case 'deck': {
      const { contentBase, deploymentId, coverPath, page, avatarUrl } = input
      const author: AuthorMark = avatarUrl
        ? { kind: 'picture', url: avatarUrl }
        : { kind: 'initial' }
      // Only a cover the deck names needs the content origin; the generated
      // cover and the page images are paths of this service.
      const cover: NoteImage = contentBase
        ? { kind: 'image', url: coverUrl(contentBase, deploymentId, coverPath) }
        : coverPath === null
          ? { kind: 'image', url: coverShotPath(deploymentId) }
          : { kind: 'title' }
      const pageImage: NoteImage =
        page !== null && page <= MAX_SHOT_PAGE
          ? { kind: 'image', url: pageShotPath(deploymentId, page) }
          : cover
      return { kind: 'open', cover, pageImage, author }
    }
  }
}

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

export type Section<Key> = { key: Key; notes: ListNote[] }
export type SlideArrangement = {
  kind: 'slide'
  groups: ReturnType<typeof slideGroups>
}
export type Arrangement =
  | SlideArrangement
  | { kind: 'color'; sections: Section<StickyColor>[] }
  | { kind: 'newest' | 'oldest'; sections: Section<string>[] }

const tokyoDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' })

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
    const key = tokyoDay.format(note.createdAt * 1000)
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
