import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { currentOwner } from '../../../auth/owner-middleware'
import { findAuthor } from '../../../share/store'
import { formOnly } from '../../../site/form-only-middleware'
import { signedOut } from '../../../site/form-response-routes'
import { unblock } from '../../../blocks/store'

/** Unblocks, from the settings, and returns there. */
export default defineHandler({ param: z.object({ handle: z.string() }) })(
  formOnly,
  csrf(),
  async (c, { param }) => {
    const owner = await currentOwner(c)
    if (!owner)
      return signedOut(c, () =>
        c.redirect(routeOf('GET /settings/blocks'), 303),
      )
    // A suspended person can be unblocked too, so the list can always shrink.
    const author = await findAuthor(c.env.DB, param.handle)
    if (author)
      await unblock(c.env.DB, {
        blocker: owner.userId,
        blocked: author.userId,
      })
    return c.redirect(routeOf('GET /settings/blocks'), 303)
  },
)
