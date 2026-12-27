import { sharePath } from '../share/path'
import type { ListedSlide } from '../site/listed-slide'
import type { Availability } from './availability'
import type { StickyColor } from './note-rules'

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

export const notePath = (
  slide: Extract<Availability, { kind: 'readable' }>,
  page: number | null,
) =>
  'path' in slide
    ? slide.path
    : sharePath(slide.handle, slide.slug, page ?? undefined)

/** The URL the copied text points at: the page's shared URL, or the external slide's. */
export function copyUrl(row: ListNote, slide: Parameters<typeof notePath>[0]) {
  if ('externalUrl' in row) return row.externalUrl
  return notePath(slide, row.page === 1 ? null : row.page)
}
