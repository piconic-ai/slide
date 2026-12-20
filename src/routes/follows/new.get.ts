import { defineHandler } from '../../app/handler-routes'
import { currentOwner } from '../../auth/owner-middleware'
import { privatePage } from '../../site/private-page-routes'
import { hasMuted } from '../../mutes/store'
import { blockedBetween } from '../../blocks/store'
import { returnToShare } from '../../share/path'
import { findVisibleAuthor } from '../../share/store'
import { langOf } from '../../site/lang'
import {
  followFormBody,
  followTitle,
  mutedFollowBody,
  refusedFollowBody,
} from '../../follows/pages'
import { isFollowing } from '../../follows/store'
import { signInPage } from '../../follows/shared-routes'

export default defineHandler(async (c) => {
  const author = await findVisibleAuthor(c.env.DB, c.req.query('handle'))
  if (!author) return c.notFound()
  const owner = await currentOwner(c)
  if (owner?.userId === author.userId) return c.notFound()
  const slide = returnToShare(c.req.query('slide'))
  if (!owner) return signInPage(c, slide)

  const lang = langOf(c)
  const muted = await hasMuted(c.env.DB, {
    muter: owner.userId,
    muted: author.userId,
  })
  if (muted)
    return privatePage(
      c,
      followTitle(lang),
      mutedFollowBody(author.handle, slide, lang),
    )
  // Only that following is not possible; never who blocked whom.
  if (await blockedBetween(c.env.DB, owner.userId, author.userId))
    return privatePage(c, followTitle(lang), refusedFollowBody(slide, lang))
  const following = await isFollowing(c.env.DB, {
    follower: owner.userId,
    followee: author.userId,
  })
  return privatePage(
    c,
    followTitle(lang, following),
    followFormBody(author.handle, slide, following, lang),
  )
})
