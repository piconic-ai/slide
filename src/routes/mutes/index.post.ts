import { csrf } from 'hono/csrf'
import { defineHandler } from '../../app/handler-routes'
import { currentOwner } from '../../auth/owner-middleware'
import { findVisibleAuthor } from '../../share/store'
import { formOnly } from '../../site/form-only-middleware'
import { signedOut } from '../../site/form-response-routes'
import { mute } from '../../mutes/store'
import { returnToSlide } from '../../mutes/return-to'
import { afterMute, signInPage } from '../../mutes/shared-routes'

export default defineHandler(formOnly, csrf(), async (c) => {
  const form = await c.req.parseBody({ all: true })
  const slide = returnToSlide(form.slide)
  const owner = await currentOwner(c)
  if (!owner) return signedOut(c, () => signInPage(c, slide))
  const author = await findVisibleAuthor(c.env.DB, form.handle)
  const pair = author && { muter: owner.userId, muted: author.userId }
  if (pair)
    await mute(c.env.DB, { ...pair, now: Math.floor(Date.now() / 1000) })
  return afterMute(c, pair, slide)
})
