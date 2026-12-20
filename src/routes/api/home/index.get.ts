import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { currentOwner } from '../../../auth/owner-middleware'
import { contentBaseOf } from '../../../preview/config'
import { readCitedCounts } from '../../../citations/pair-store'
import { listPublicDecks } from '../../../share/store'
import { parseDeckPage } from '../../../site/home-more-query'
import { toHomeLists } from '../../../site/home-lists'
import { HOME_FOLLOWING_SHOWN } from '../../../site/home-shape'
import {
  defineHandler,
  HomeEnv,
  recentDeckSchema,
} from '../../../site/home-shared-routes'

/**
 * What the top page shows a signed-in visitor: the new slides of the people
 * they follow. It asks after the page loads. The answer is personal;
 * a request without a session is answered with nothing.
 */
export default defineHandler({
  response: z
    .strictObject({ following: z.array(recentDeckSchema).readonly() })
    .nullable(),
})(async (c) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('Vary', 'Cookie', { append: true })
  const page = parseDeckPage(c.req.query(), HOME_FOLLOWING_SHOWN)
  if (!page)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const owner = await currentOwner(c)
  if (!owner) return null
  const following = await listPublicDecks(c.env.DB, {
    limit: page.limit,
    viewer: owner.userId,
    followedBy: owner.userId,
    after: page.after,
  })
  const citedBy = await readCitedCounts(
    c.env.DB,
    following.map((deck) => deck.handle),
    owner.userId,
  )
  return toHomeLists(following, contentBaseOf(c.env), citedBy)
})
