import {
  isStickyColor,
  isStickyPage,
  type StickyColor,
} from './note-rules'

export interface ViewerNote {
  id: string
  page: number | null
  color: StickyColor
  note: string
  createdAt: number
}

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
