import { z } from 'zod'
import { exportedSlide, type UpdatedListNote } from '../sticky-notes/export'
import { MAX_CURSOR_LENGTH } from './files-page'

const key = z.strictObject({
  createdAt: z.number().int().nonnegative(),
  id: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_-]+$/),
})
type Key = z.infer<typeof key>
const pageSize = 50

export function decodeNoteCursor(text: string): Key | null {
  if (text.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(text))
    return null
  try {
    return key.parse(
      JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/'))),
    )
  } catch {
    return null
  }
}

function newestFirst(a: Key, b: Key) {
  return b.createdAt - a.createdAt || (a.id < b.id ? -1 : Number(a.id > b.id))
}

export function notesPage<T extends Key>(
  rows: readonly T[],
  cursor: Key | null,
) {
  const remaining = rows
    .filter((row) => !cursor || newestFirst(row, cursor) > 0)
    .sort(newestFirst)
  const notes = remaining.slice(0, pageSize)
  const last = notes.at(-1)
  const nextCursor =
    remaining.length > pageSize && last
      ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id }))
          .replaceAll('+', '-')
          .replaceAll('/', '_')
          .replace(/=+$/, '')
      : null
  return { notes, nextCursor }
}

export function stickyNoteView(origin: string, row: UpdatedListNote) {
  const { page, note, marked, createdAt, updatedAt } = row
  const { url, readable } = exportedSlide(origin, row)
  return {
    url,
    readable,
    page,
    note,
    marked,
    createdAt: new Date(createdAt * 1000).toISOString(),
    updatedAt: new Date(updatedAt * 1000).toISOString(),
  }
}
