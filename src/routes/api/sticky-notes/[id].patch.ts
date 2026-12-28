import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../auth/owner-middleware'
import { updateStickyNoteSchema } from '../../../sticky-notes/note'
import { updateStickyNote } from '../../../sticky-notes/store'
import {
  notePathSchema,
  createdNoteSchema,
  ownOrigin,
  jsonOnly,
  invalid,
  now,
  notFound,
  statusOf,
} from '../../../sticky-notes/shared-routes'

export default defineHandler({
  param: notePathSchema,
  response: createdNoteSchema,
})(requireOwner, ownOrigin, jsonOnly, async (c, { param }) => {
  const body = updateStickyNoteSchema.safeParse(
    await c.req.json().catch(() => null),
  )
  if (!body.success) throw new HTTPException(400, { res: c.json(invalid, 400) })
  const note = await updateStickyNote(c.env.DB, {
    userId: c.get('owner').userId,
    id: param.id,
    patch: body.data,
    now: now(),
  })
  if (!note) throw new HTTPException(404, { res: c.json(notFound, 404) })
  c.status(statusOf(note, body.data.note))
  return { note }
})
