import type { Lang } from '../site/i18n'
import {
  checkNewNote,
  isStickyColor,
  isStickyPage,
  type StickyColor,
} from './note-rules'
import { stickyText } from './viewer-text'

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

export const targetPage = (note: ViewerNote) => note.page ?? 1

export const pageMarks = (notes: ViewerNote[]) =>
  notes
    .filter((n): n is ViewerNote & { page: number } => n.page !== null)
    .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt)

export function markLabel(note: ViewerNote & { page: number }, lang: Lang) {
  const t = stickyText[lang]
  const points = [...note.note.trim()]
  const excerpt = points.slice(0, 32).join('') + (points.length > 32 ? '…' : '')
  return (
    t.mark(note.page, t.colors[note.color]) + (excerpt ? ': ' + excerpt : '')
  )
}

export function editBody(original: ViewerNote, memo: unknown, color: unknown) {
  const result = checkNewNote(memo, color, original.page)
  if (!result.success) return result
  const next = result.data
  return {
    success: true as const,
    data: {
      ...(original.note !== next.note && { note: next.note }),
      ...(original.color !== next.color && { color: next.color }),
    },
  }
}
