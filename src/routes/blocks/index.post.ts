import { csrf } from 'hono/csrf'
import { defineHandler } from '../../app/handler-routes'
import { currentOwner } from '../../auth/owner-middleware'
import { findVisibleAuthor } from '../../share/store'
import { formOnly } from '../../site/form-only-middleware'
import { signedOut } from '../../site/form-response-routes'
import { block } from '../../blocks/store'
import { backOf, signInPage } from '../../blocks/shared-routes'

/**
 * Blocks and returns to where the question was asked. Asking about oneself
 * or a handle nobody visible holds changes nothing and answers the same.
 */
export default defineHandler(formOnly, csrf(), async (c) => {
  const form = await c.req.parseBody({ all: true })
  const back = backOf(form.slide)
  const owner = await currentOwner(c)
  if (!owner) return signedOut(c, () => signInPage(c, back))
  const author = await findVisibleAuthor(c.env.DB, form.handle)
  if (author)
    await block(c.env.DB, {
      blocker: owner.userId,
      blocked: author.userId,
      now: Math.floor(Date.now() / 1000),
    })
  return c.redirect(back, 303)
})
