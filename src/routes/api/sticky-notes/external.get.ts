import { externalNoteDocument } from '../../../sticky-notes/external-store'
import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../auth/owner-middleware'
import { listExternalNotes } from '../../../sticky-notes/store'
import { notesSchema, notFound } from '../../../sticky-notes/shared-routes'

export default defineHandler({ response: notesSchema })(
  requireOwner,
  async (c) => {
    const userId = c.get('owner').userId
    const doc = await externalNoteDocument(
      c.env.DB,
      c.req.query('key') ?? '',
      c.env.PUBLIC_ORIGIN ?? new URL(c.req.url).origin,
      userId,
    )
    if (doc.kind !== 'readable')
      throw new HTTPException(404, { res: c.json(notFound, 404) })
    return { notes: await listExternalNotes(c.env.DB, userId, doc.url) }
  },
)
