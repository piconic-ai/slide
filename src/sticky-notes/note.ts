import { z } from 'zod'
import type { stickyNotes } from '../db/schema'
import { COMMUNITY_COLORS } from '../site/cover-pattern'

export const stickyColorSchema = z.enum(COMMUNITY_COLORS)
export type StickyColor = z.infer<typeof stickyColorSchema>
export const DEFAULT_STICKY_COLOR = 'yellow' satisfies StickyColor

const noteText = z.string().refine((text) => [...text].length <= 1000)
export const createStickyNoteSchema = z.strictObject({
  note: noteText.default(''),
  color: stickyColorSchema.default(DEFAULT_STICKY_COLOR),
  page: z.number().int().min(1).max(9999).nullable(),
})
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
