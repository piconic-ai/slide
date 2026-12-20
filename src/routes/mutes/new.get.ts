import { defineHandler } from '../../app/handler-routes'
import { currentOwner } from '../../auth/owner-middleware'
import { privatePage } from '../../site/private-page-routes'
import { findVisibleAuthor } from '../../share/store'
import { langOf } from '../../site/lang'
import { muteFormBody, muteTitle } from '../../mutes/pages'
import { returnToSlide } from '../../mutes/return-to'
import { signInPage } from '../../mutes/shared-routes'

export default defineHandler(async (c) => {
  const author = await findVisibleAuthor(c.env.DB, c.req.query('handle'))
  if (!author) return c.notFound()
  const owner = await currentOwner(c)
  if (owner?.userId === author.userId) return c.notFound()
  const slide = returnToSlide(c.req.query('slide'))
  if (!owner) return signInPage(c, slide)
  const lang = langOf(c)
  return privatePage(
    c,
    muteTitle(lang),
    muteFormBody(author.handle, slide, lang),
  )
})
