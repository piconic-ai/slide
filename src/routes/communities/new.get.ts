import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import { privatePage } from '../../site/private-page-routes'
import { langOf } from '../../site/lang'
import {
  emptyNewCommunityForm,
  newCommunityBody,
  newCommunityTitle,
} from '../../communities/new-page'
import { carriedLink, newCommunityPath } from '../../communities/new-landing'

/**
 * The page that makes a community. Someone not signed in is sent to sign
 * in (F30-AC10). From an event's page, the group's page comes along as the
 * first link (F30-AC73).
 */
export default defineHandler(async (c) => {
  const owner = await currentOwner(c)
  const link = carriedLink(c.req.query('link'))
  if (!owner)
    return c.redirect(
      routeOf('GET /login', { query: { to: newCommunityPath(link) } }),
      303,
    )
  const lang = langOf(c)
  return privatePage(
    c,
    newCommunityTitle(lang),
    newCommunityBody(emptyNewCommunityForm(link ?? ''), lang),
    200,
    'narrow',
  )
})
