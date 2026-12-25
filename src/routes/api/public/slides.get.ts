import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { listTranslationCaps } from '../../../translations/list-translation-caps'
import { currentOwner } from '../../../auth/owner-middleware'
import { RECENT_DECKS_SHOWN } from '../../../share/list-pages'
import { parseDeckPage } from '../../../site/home-more-query'
import { newSlideCards } from '../../../site/home-render-routes'
import {
  defineHandler,
  HomeEnv,
  homeSlideSchema,
} from '../../../site/home-shared-routes'

/** The public slides "show more" adds to the new ones (F44-AC42). */
export default defineHandler({ response: z.array(homeSlideSchema) })(async (
  c,
) => {
  const page = parseDeckPage(c.req.query(), RECENT_DECKS_SHOWN)
  if (!page)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const owner = await currentOwner(c, { allowSuspended: true })
  c.header('Cache-Control', owner ? 'private, no-store' : 'public, max-age=60')
  c.header('Vary', 'Cookie', { append: true })
  const caps = listTranslationCaps(c.env.TRANSLATION_LIMITS)
  const viewer = owner?.userId ?? null
  return newSlideCards(c.env, { ...page, viewer }, caps, 'json')
})
