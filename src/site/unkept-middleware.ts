import { routeOf } from '@/zero/shared'
import type { MiddlewareHandler } from 'hono'
import { mayBeKept } from './kept-lists'

/**
 * Chrome keeps a page of a signed-in reader only where no script of it got an
 * answer with no-store. So a list, and the session it asks for, leave that out
 * for a script that says it in the request: no cache writes down the answer to
 * such a request, whatever it says itself (RFC 9111, 5.2.1.5). Every other answer
 * says no-store as ever, and has Chrome give up the page whose script asked.
 */
export const unkept: MiddlewareHandler = async (c, next) => {
  await next()
  const { path } = c.req
  const said = c.res.headers.get('Cache-Control')
  if (
    said &&
    c.req.header('Cache-Control') === 'no-store' &&
    (mayBeKept(path) || path === routeOf('GET /api/session'))
  )
    c.header('Cache-Control', said.replace('no-store', 'no-cache'))
}
