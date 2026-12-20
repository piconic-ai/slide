import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { currentOwner } from '../../../auth/owner-middleware'
import { contentBaseOf } from '../../../preview/config'
import { readCitedCounts } from '../../../citations/pair-store'
import { parseDeckPage } from '../../../site/home-more-query'
import { listFollowedCommunityTalks } from '../../../communities/feed-store'
import { toHomeCommunities } from '../../../site/home-communities'
import { HOME_COMMUNITIES_SHOWN } from '../../../site/home-shape'
import {
  defineHandler,
  HomeEnv,
  recentDeckSchema,
  cardCommunitySchema,
} from '../../../site/home-shared-routes'

/**
 * What the "followed communities" tab shows a signed-in visitor: the
 * newest public slides of the communities they follow, as the people's are
 * asked for above; none for a visitor who follows no community
 * (F03-AC169). Null for a request without a session (F03-AC168).
 */
export default defineHandler({
  response: z
    .strictObject({
      talks: z
        .array(recentDeckSchema.extend({ community: cardCommunitySchema }))
        .readonly(),
    })
    .nullable(),
})(async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('Vary', 'Cookie', { append: true })
  const page = parseDeckPage(c.req.query(), HOME_COMMUNITIES_SHOWN)
  if (!page)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const owner = await currentOwner(c)
  if (!owner) return null
  const talks = await listFollowedCommunityTalks(c.env.DB, {
    viewer: owner.userId,
    limit: page.limit,
    offset: 0,
    after: page.after,
  })
  const citedBy = await readCitedCounts(
    c.env.DB,
    talks.map((talk) => talk.handle),
    owner.userId,
  )
  return toHomeCommunities(talks, contentBaseOf(c.env), citedBy)
})
