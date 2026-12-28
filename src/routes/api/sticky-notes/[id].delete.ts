import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../auth/owner-middleware'
import { deleteStickyNoteSchema } from '../../../sticky-notes/note'
import { removeStickyNote } from '../../../sticky-notes/store'
import {
  notePathSchema,
  ownOrigin,
  notFound,
  invalid,
} from '../../../sticky-notes/shared-routes'

export default defineHandler({ param: notePathSchema })(
  requireOwner,
  ownOrigin,
  async (c, { param }) => {
    const text = await c.req.text()
    const body = deleteStickyNoteSchema.safeParse(text ? jsonOf(text) : {})
    if (!body.success)
      throw new HTTPException(400, { res: c.json(invalid, 400) })
    const left = await removeStickyNote(
      c.env.DB,
      { userId: c.get('owner').userId, id: param.id },
      body.data.was,
    )
    if (left.kind === 'none')
      throw new HTTPException(404, { res: c.json(notFound, 404) })
    if (left.kind === 'there') return c.json({ note: left.note }, 409)
    return c.body(null, 204)
  },
)

function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
