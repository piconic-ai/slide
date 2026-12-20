import { defineHandler } from '../../app/handler-routes'
import { currentOwner } from '../../auth/owner-middleware'
import { privatePage } from '../../site/private-page-routes'
import { readProfile } from '../../profile/store'
import { findVisibleAuthor } from '../../share/store'
import { langOf } from '../../site/lang'
import { blockFormBody, blockTitle } from '../../blocks/pages'
import { backOf, signInPage } from '../../blocks/shared-routes'

/**
 * The question before blocking. An unknown, suspended or malformed handle
 * and the reader's own handle answer 404 alike.
 */
export default defineHandler(async (c) => {
  const author = await findVisibleAuthor(c.env.DB, c.req.query('handle'))
  if (!author) return c.notFound()
  const owner = await currentOwner(c)
  if (owner?.userId === author.userId) return c.notFound()
  const back = backOf(c.req.query('slide'))
  if (!owner) return signInPage(c, back)
  const profile = await readProfile(c.env.DB, author.userId)
  const lang = langOf(c)
  return privatePage(
    c,
    blockTitle(lang),
    blockFormBody(
      {
        handle: author.handle,
        name: profile?.name ?? null,
        avatarUrl: profile?.avatarUrl ?? null,
      },
      back,
      lang,
    ),
    200,
    'narrow',
  )
})
