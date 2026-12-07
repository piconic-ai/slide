import { z } from 'zod'
import type { stickyNotes } from '../db/schema'
import {
  DEFAULT_STICKY_COLOR,
  NOTE_MAX_CODE_POINTS,
  PAGE_MAX,
  PAGE_MIN,
  STICKY_COLORS,
  noteFits,
} from './note-rules'

export { DEFAULT_STICKY_COLOR }
export type { StickyColor } from './note-rules'
export const stickyColorSchema = z.enum(STICKY_COLORS)

const noteText = z
  .string()
  .refine(noteFits, `At most ${NOTE_MAX_CODE_POINTS} characters`)
export const createStickyNoteSchema = z.strictObject({
  note: noteText.default(''),
  color: stickyColorSchema.default(DEFAULT_STICKY_COLOR),
  page: z.number().int().min(PAGE_MIN).max(PAGE_MAX).nullable(),
})
export const externalStickyNoteSchema = createStickyNoteSchema
  .omit({ page: true })
  .extend({ key: z.string().max(2000) })
export type CreateStickyNote = z.infer<typeof createStickyNoteSchema>

export const updateStickyNoteSchema = z.union([
  z.strictObject({ note: noteText, color: stickyColorSchema.optional() }),
  z.strictObject({ note: noteText.optional(), color: stickyColorSchema }),
])
export type UpdateStickyNote = z.infer<typeof updateStickyNoteSchema>

type ViewColumns = Pick<
  typeof stickyNotes.$inferSelect,
  'id' | 'target_kind' | 'page' | 'note' | 'color' | 'created_at' | 'updated_at'
>

export function toStickyNoteView(row: ViewColumns) {
  const fields = {
    id: row.id,
    note: row.note,
    color: row.color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
  return row.target_kind === 'deck'
    ? { ...fields, kind: row.target_kind, page: row.page }
    : { ...fields, kind: row.target_kind }
}

export type StickyNoteView = ReturnType<typeof toStickyNoteView>
