import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { requireOwner } from '../../../auth/owner-middleware'
import { removeStickyNote } from '../../../sticky-notes/store'
import {
  notePathSchema,
  ownOrigin,
  notFound,
} from '../../../sticky-notes/shared-routes'

export default defineHandler({ param: notePathSchema })(
  requireOwner,
  ownOrigin,
  async (c, { param }) => {
    const removed = await removeStickyNote(c.env.DB, {
      userId: c.get('owner').userId,
      id: param.id,
    })
    if (!removed) throw new HTTPException(404, { res: c.json(notFound, 404) })
    return c.body(null, 204)
  },
)
