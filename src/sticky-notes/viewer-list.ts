import type { Lang } from '../site/i18n'
import { stickyText } from './viewer-text'
import {
  checkNewNote,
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

export const targetPage = (note: ViewerNote) => note.page ?? 1

export function pageMarks(notes: ViewerNote[], lang: Lang) {
  const t = stickyText[lang]
  const groups = new Map<number, ViewerNote[]>()
  for (const note of [...notes].sort((a, b) => a.createdAt - b.createdAt)) {
    if (note.page === null) continue
    const group = groups.get(note.page)
    if (group) group.push(note)
    else groups.set(note.page, [note])
  }
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([page, group]) => ({
      page,
      count: group.length,
      label: t.mark(
        t.page(page),
        group.map((note) => t.colors[note.color]),
      ),
      dots: group.slice(0, 3),
    }))
}

export function editBody(original: ViewerNote, memo: unknown, color: unknown) {
  // A memo left as it is is not checked again: one longer than today's limit
  // stays readable, and its color can still change.
  const unchanged = memo === original.note
  const result = checkNewNote(unchanged ? '' : memo, color, original.page)
  if (!result.success) return result
  const next = result.data
  return {
    success: true as const,
    data: {
      ...(!unchanged && { note: next.note }),
      ...(original.color !== next.color && { color: next.color }),
    },
  }
}

export function noteOnPage(notes: ViewerNote[], page: number | null) {
  return notes.find((note) => note.page === page) ?? null
}
