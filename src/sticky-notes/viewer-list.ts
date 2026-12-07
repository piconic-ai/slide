import type { Lang } from '../site/i18n'
import {
  checkNewNote,
  isStickyColor,
  isStickyPage,
  type StickyColor,
} from './note-rules'
import { stickyText } from './viewer-text'

export interface DeckNote {
  id: string
  page: number | null
  color: StickyColor
  note: string
  createdAt: number
}

function isDeckNote(value: unknown): value is DeckNote {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    value.kind === 'deck' &&
    'id' in value &&
    typeof value.id === 'string' &&
    'page' in value &&
    (value.page === null || isStickyPage(value.page)) &&
    'note' in value &&
    typeof value.note === 'string' &&
    'color' in value &&
    isStickyColor(value.color) &&
    'createdAt' in value &&
    typeof value.createdAt === 'number' &&
    Number.isSafeInteger(value.createdAt)
  )
}

export function readDeckNotes(value: unknown): DeckNote[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('notes' in value) ||
    !Array.isArray(value.notes) ||
    !value.notes.every(isDeckNote)
  )
    throw new Error('Invalid notes')
  return value.notes
}

export const targetPage = (note: DeckNote) => note.page ?? 1

export const pageMarks = (notes: DeckNote[]) =>
  notes
    .filter((n): n is DeckNote & { page: number } => n.page !== null)
    .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt)

export function markLabel(note: DeckNote & { page: number }, lang: Lang) {
  const t = stickyText[lang]
  const points = [...note.note.trim()]
  const excerpt = points.slice(0, 32).join('') + (points.length > 32 ? '…' : '')
  return (
    t.mark(note.page, t.colors[note.color]) + (excerpt ? ': ' + excerpt : '')
  )
}

export function editBody(original: DeckNote, memo: unknown, color: unknown) {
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
