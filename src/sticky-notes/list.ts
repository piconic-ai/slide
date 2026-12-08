import { sharePath } from '../share/path'
import type { Availability } from './availability'
import { isStickyColor, type StickyColor } from './note-rules'

export type ListNote = {
  id: string
  page: number | null
  note: string
  color: StickyColor
  createdAt: number
  slide: Availability
} & ({ deckId: string } | { externalUrl: string })
const groupKey = (row: ListNote) =>
  'deckId' in row ? 'deck:' + row.deckId : 'external:' + row.externalUrl
export const colorFilter = (value: unknown) =>
  isStickyColor(value) ? value : null
/** The reader's own list of notes. */
export const NOTES_PATH = '/my/sticky-notes'
export const listPath = (color: StickyColor | null) =>
  color ? NOTES_PATH + '?color=' + color : NOTES_PATH
export const notePath = (
  slide: Extract<Availability, { kind: 'readable' }>,
  page: number | null,
) =>
  'path' in slide
    ? slide.path
    : sharePath(slide.handle, slide.slug, page ?? undefined)

export function groupNotes(
  rows: readonly ListNote[],
  color: StickyColor | null,
) {
  const groups = new Map<string, ListNote[]>()
  for (const row of rows) {
    if (color && row.color !== color) continue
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
