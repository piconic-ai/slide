import { csrf } from 'hono/csrf'
import { defineHandler } from '../../../app/handler-routes'
import { z } from 'zod'
import { currentOwner } from '../../../auth/owner-middleware'
import { returnToShare } from '../../../share/path'
import { findAuthor } from '../../../share/store'
import { formOnly } from '../../../site/form-only-middleware'
import { signedOut } from '../../../site/form-response-routes'
import { unfollow } from '../../../follows/store'
import { signInPage, afterFollow } from '../../../follows/shared-routes'

export default defineHandler({
  param: z.object({ handle: z.string() }),
})(formOnly, csrf(), async (c, { param }) => {
  const form = await c.req.parseBody({ all: true })
  const back = returnToShare(form.slide)
  const owner = await currentOwner(c)
  if (!owner) return signedOut(c, () => signInPage(c, back))
  const author = await findAuthor(c.env.DB, param.handle)
  const pair = author && { follower: owner.userId, followee: author.userId }
  if (pair) await unfollow(c.env.DB, pair)
  return afterFollow(c, pair, back)
})
