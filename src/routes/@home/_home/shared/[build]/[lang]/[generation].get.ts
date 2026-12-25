import { defineHandler } from '@/zero/server'
import { routeOf } from '@/zero/shared'
import { keepWhileCurrent } from '../../../../../../site/home-cache-routes'
import { sharedPartSchema } from '../../../../../../site/home-shared-routes'
import { renderHome } from '../../../../../../site/home-render-routes'

/** The top page as every visitor sees it, for the shared cache. */
export default defineHandler({ param: sharedPartSchema })((c, { param }) =>
  keepWhileCurrent(c, param, async (lang) => {
    const url = new URL(routeOf('GET /'), c.env.PUBLIC_ORIGIN)
    const { body, headers } = await renderHome(c, lang, url, null)
    return new Response(body(), { headers })
  }),
)
