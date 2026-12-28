import { externalNoteDocument } from '../../../sticky-notes/external-store'
import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../auth/owner-middleware'
import { externalStickyNoteSchema } from '../../../sticky-notes/note'
import { createExternalNote } from '../../../sticky-notes/store'
import {
  createdNoteSchema,
  ownOrigin,
  jsonOnly,
  invalid,
  notFound,
  now,
  statusOf,
} from '../../../sticky-notes/shared-routes'

export default defineHandler({ response: createdNoteSchema })(
  requireOwner,
  ownOrigin,
  jsonOnly,
  async (c) => {
    const body = externalStickyNoteSchema.safeParse(
      await c.req.json().catch(() => null),
    )
    if (!body.success)
      throw new HTTPException(400, { res: c.json(invalid, 400) })
    const userId = c.get('owner').userId
    const doc = await externalNoteDocument(
      c.env.DB,
      body.data.key,
      c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
      userId,
    )
    if (doc.kind !== 'readable')
      throw new HTTPException(404, { res: c.json(notFound, 404) })
    const id = crypto.randomUUID()
    const note = await createExternalNote(
      c.env.DB,
      userId,
      id,
      doc,
      body.data,
      now(),
    )
    c.status(note.id === id ? 201 : statusOf(note, body.data.note))
    return { note }
  },
)
