import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { currentOwner } from '../../../../auth/owner-middleware'
import { formOnly } from '../../../../site/form-only-middleware'
import { parseListQuery, listPath } from '../../../../sticky-notes/list'
import { removeStickyNote } from '../../../../sticky-notes/store'
import { login } from '../../../../sticky-notes/list-shared-routes'

export default defineHandler({ param: z.object({ id: z.string() }) })(
  formOnly,
  csrf(),
  async (c, { param }) => {
    const owner = await currentOwner(c)
    if (!owner) return login(c)
    await removeStickyNote(c.env.DB, {
      userId: owner.userId,
      id: param.id,
    })
    return c.redirect(listPath(parseListQuery(c.req.query())), 303)
  },
)
