import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { currentOwner } from '../../../auth/owner-middleware'
import { findAuthor, findVisibleAuthor } from '../../../share/store'
import { formOnly } from '../../../site/form-only-middleware'
import { signedOut } from '../../../site/form-response-routes'
import { unmute } from '../../../mutes/store'
import { afterMute } from '../../../mutes/shared-routes'

export default defineHandler({
  param: z.object({ handle: z.string() }),
})(formOnly, csrf(), async (c, { param }) => {
  const owner = await currentOwner(c)
  if (!owner)
    return signedOut(c, () => c.redirect(routeOf('GET /settings/blocks'), 303))
  const author = await findAuthor(c.env.DB, param.handle)
  const pair = author && { muter: owner.userId, muted: author.userId }
  if (pair) await unmute(c.env.DB, pair)
  const visible = await findVisibleAuthor(c.env.DB, param.handle)
  return afterMute(c, pair, routeOf('GET /settings/blocks'), visible !== null)
})
