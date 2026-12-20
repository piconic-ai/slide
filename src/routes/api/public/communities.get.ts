import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { parseCommunityPage } from '../../../site/home-more-query'
import { toHomeCommunityCard } from '../../../communities/community-card'
import { listNewCommunities } from '../../../communities/list-store'
import { HOME_NEW_COMMUNITIES_SHOWN } from '../../../site/home-shape'
import {
  defineHandler,
  HomeEnv,
  cardImageSchema,
  cardLogoSchema,
} from '../../../site/home-shared-routes'

const homeCommunityCardSchema = z.strictObject({
  href: z.string(),
  name: z.string(),
  description: z.string(),
  cover: z.discriminatedUnion('kind', [
    cardImageSchema,
    z.strictObject({
      kind: z.literal('pattern'),
      squares: z.array(z.string()).readonly(),
    }),
  ]),
  logo: cardLogoSchema,
  after: z.strictObject({ at: z.number(), id: z.number() }),
})

/**
 * The newest communities the top page fetches after it loads (F30-AC48).
 * Every visitor gets the same list, whoever made them, so a shared cache
 * may keep it for a minute.
 */
export default defineHandler({ response: z.array(homeCommunityCardSchema) })(
  async (c) => {
    const page = parseCommunityPage(c.req.query(), HOME_NEW_COMMUNITIES_SHOWN)
    if (!page)
      throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
    const shown = await listNewCommunities(c.env.DB, {
      limit: page.limit,
      offset: 0,
      after: page.after,
    })
    c.header('Cache-Control', 'public, max-age=60')
    return shown.map(toHomeCommunityCard)
  },
)
