import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { listTranslationCaps } from '../../../translations/list-translation-caps'
import { currentOwner } from '../../../auth/owner-middleware'
import { parseDeckPage, titlesLang } from '../../../site/home-more-query'
import { newSlideCards } from '../../../site/home-render-routes'
import {
  defineHandler,
  homeSlideSchema,
} from '../../../site/home-shared-routes'

/** How many come when the query names no number. */
const UNASKED = 8

/** The public slides "show more" adds to the new ones (F44-AC42). */
export default defineHandler({ response: z.array(homeSlideSchema) })(async (
  c,
) => {
  const page = parseDeckPage(c.req.query(), UNASKED)
  if (!page)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const owner = await currentOwner(c, { allowSuspended: true })
  // Not no-store, for which Chrome would give up the page that asked (F53-AC11).
  c.header('Cache-Control', owner ? 'private, no-cache' : 'public, max-age=60')
  c.header('Vary', 'Cookie', { append: true })
  const caps = listTranslationCaps(c.env.TRANSLATION_LIMITS)
  const viewer = owner?.userId ?? null
  return newSlideCards(
    c.env,
    { ...page, viewer },
    caps,
    'json',
    titlesLang(c.req.query()),
  )
})
