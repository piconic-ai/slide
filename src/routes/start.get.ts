import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'

/**
 * The page that explained signing in is gone: the top page is where slides
 * are put, and the header's way in goes to the login page. Old links land
 * on the top page.
 */
export default defineHandler((c) => c.redirect(routeOf('GET /'), 303))
