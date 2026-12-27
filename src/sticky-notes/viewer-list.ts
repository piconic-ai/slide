import type { StickyNoteView } from './note'
import { isStickyColor, isStickyPage, type StickyColor } from './note-rules'

export interface ViewerNote {
  id: string
  page: number | null
  color: StickyColor
  marked: boolean
  note: string
  createdAt: number
}

/** A note as the page of its slides has it from the start. */
export const viewerNoteOf = (view: StickyNoteView): ViewerNote => ({
  id: view.id,
  page: view.kind === 'deck' ? view.page : null,
  color: view.color,
  marked: view.marked,
  note: view.note,
  createdAt: view.createdAt,
})

function hasNoteFields(value: unknown): value is Omit<ViewerNote, 'page'> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'note' in value &&
    typeof value.note === 'string' &&
    'color' in value &&
    isStickyColor(value.color) &&
    'marked' in value &&
    typeof value.marked === 'boolean' &&
    'createdAt' in value &&
    typeof value.createdAt === 'number' &&
    Number.isSafeInteger(value.createdAt)
  )
}

export function readViewerNotes(
  value: unknown,
  external = false,
): ViewerNote[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('notes' in value) ||
    !Array.isArray(value.notes)
  )
    throw new Error('Invalid notes')
  return value.notes.map((row: unknown) => {
    if (!hasNoteFields(row) || !('kind' in row)) throw new Error('Invalid note')
    if (external && row.kind === 'external' && !('page' in row))
      return { ...row, page: null }
    if (
      !external &&
      row.kind === 'deck' &&
      'page' in row &&
      (row.page === null || isStickyPage(row.page))
    )
      return { ...row, page: row.page }
    throw new Error('Invalid note')
  })
}

export function noteOnPage(notes: ViewerNote[], page: number | null) {
  return notes.find((note) => note.page === page) ?? null
}

/** The order of the notes beside the slides: by page, and then as they were stuck. */
export const byPage = (one: ViewerNote, other: ViewerNote) =>
  (one.page ?? 0) - (other.page ?? 0) || one.createdAt - other.createdAt
