import { recordFrom } from '../../metrics/record-routes'
import { csrf } from 'hono/csrf'
import { defineHandler } from '../../app/handler-routes'
import { currentOwner } from '../../auth/owner-middleware'
import { returnToShare } from '../../share/path'
import { findVisibleAuthor } from '../../share/store'
import { formOnly } from '../../site/form-only-middleware'
import { signedOut } from '../../site/form-response-routes'
import { follow } from '../../follows/store'
import { signInPage, afterFollow } from '../../follows/shared-routes'

export default defineHandler(formOnly, csrf(), async (c) => {
  const form = await c.req.parseBody({ all: true })
  const slide = returnToShare(form.slide)
  const owner = await currentOwner(c)
  if (!owner) return signedOut(c, () => signInPage(c, slide))
  const author = await findVisibleAuthor(c.env.DB, form.handle)
  const pair = author && { follower: owner.userId, followee: author.userId }
  if (
    pair &&
    (await follow(c.env.DB, {
      ...pair,
      now: Math.floor(Date.now() / 1000),
    }))
  )
    recordFrom(c, { name: 'author_followed' })
  return afterFollow(c, pair, slide)
})
