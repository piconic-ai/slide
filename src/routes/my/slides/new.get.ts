import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'

/**
 * The page that connected a repository is gone; slides are added by dropping
 * them on the list. Old links land there.
 */
export default defineHandler((c) => c.redirect(routeOf('GET /my/slides'), 303))
