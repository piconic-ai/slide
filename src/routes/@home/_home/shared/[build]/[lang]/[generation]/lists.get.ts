import { defineHandler } from '@/zero/server'
import { afterAnswer } from '../../../../../../../app/after-answer'
import { keepWhileCurrent } from '../../../../../../../site/home-cache-routes'
import { sharedPartSchema } from '../../../../../../../site/home-shared-routes'
import { readLists } from '../../../../../../../site/home-render-routes'

/**
 * The slides of the top page as every visitor sees them, for the shared cache:
 * a member who hides nobody's sees the same (home-render-routes.ts).
 */
export default defineHandler({ param: sharedPartSchema })((c, { param }) =>
  keepWhileCurrent(c, param, async (lang) =>
    Response.json(await readLists(c.env, afterAnswer(c), lang, null)),
  ),
)
