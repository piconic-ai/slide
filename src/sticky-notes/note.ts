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

/** The memo that a change is to. Another one is not written over (F48-AC140). */
const was = z.string().max(10_000).optional()
/** Without it a note is deleted whatever it says. */
export const deleteStickyNoteSchema = z.strictObject({ was })

const changes = {
  note: noteText.optional(),
  color: stickyColorSchema.optional(),
  marked: z.boolean().optional(),
}
/** One of them at least: a patch that changes nothing is none. */
export const updateStickyNoteSchema = z.union([
  z.strictObject({
    ...changes,
    note: noteText,
    was,
  }),
  z.strictObject({ ...changes, color: stickyColorSchema }),
  z.strictObject({ ...changes, marked: z.boolean() }),
])
export type UpdateStickyNote = z.infer<typeof updateStickyNoteSchema>

// The shape of a note the API returns. Responses are checked against it, so it
// holds no transforms or defaults: what passes is sent unchanged.
const noteViewFields = {
  id: z.string(),
  note: z.string(),
  color: stickyColorSchema,
  marked: z.boolean(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
}
export const stickyNoteViewSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...noteViewFields,
    kind: z.literal('deck'),
    page: z.number().int().nullable(),
  }),
  z.strictObject({ ...noteViewFields, kind: z.literal('external') }),
])
export type StickyNoteView = z.infer<typeof stickyNoteViewSchema>

type ViewColumns = Pick<
  typeof stickyNotes.$inferSelect,
  | 'id'
  | 'target_kind'
  | 'page'
  | 'note'
  | 'color'
  | 'marked_at'
  | 'created_at'
  | 'updated_at'
>

export function toStickyNoteView(row: ViewColumns): StickyNoteView {
  const fields = {
    id: row.id,
    note: row.note,
    color: row.color,
    marked: row.marked_at !== null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
  return row.target_kind === 'deck'
    ? { ...fields, kind: row.target_kind, page: row.page }
    : { ...fields, kind: row.target_kind }
}
