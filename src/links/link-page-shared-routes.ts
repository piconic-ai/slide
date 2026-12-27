import { routeOf } from '@/zero/shared'
import type { Context } from 'hono'
import { routePath } from 'hono/route'
import { recordFrom } from '../metrics/record-routes'
import { errorResponse } from '../site/errors'

export type C = Context<{ Bindings: Env }>

/**
 * What the header's language switch reopens. Under `/link/` the query is
 * the link's own, `lang` included (F45-AC33), so the switch goes through
 * `/link?to=<path>&lang=…`, which keeps the choice and comes back
 * (F45-AC59). Without a page to come back to, it is `/link` alone.
 */
export const switchUrlOf = (c: C, rest: string | null) =>
  new URL(
    rest === null
      ? routeOf('GET /link')
      : routeOf('GET /link', {
          query: { to: routeOf('GET /link') + '/' + rest },
        }),
    c.req.url,
  )

/** What follows `/link/` as it was sent: `c.req.path` would decode it. */
export function sentRestOf(c: C): string {
  const url = new URL(c.req.url)
  return url.pathname.slice((routeOf('GET /link') + '/').length) + url.search
}

/** A 404 counts as an error page shown by this route (F40-AC14). */
export const countNotFound = (c: C) =>
  recordFrom(c, {
    name: 'screen_error',
    kind: 'not_found',
    screen: routePath(c),
  })

/**
 * The answer to what cannot be read as an https address (F45-AC13): the
 * common 404. What was written is in no text and no href of it, the footer
 * included.
 */
export function refused(c: C) {
  countNotFound(c)
  return errorResponse(c, 'not_found', switchUrlOf(c, null))
}
