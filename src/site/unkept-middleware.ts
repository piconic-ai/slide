import { routeOf } from '@/zero/shared'
import type { MiddlewareHandler } from 'hono'

/** What a list asks for its reader: who they are, and where their notes are. */
const ASKED_BY_LISTS: readonly string[] = [
  routeOf('GET /api/session'),
  routeOf('GET /api/sticky-notes/slides'),
]

/**
 * A list may stand in a document that was read as another page of its reader, and
 * says no-store. Chrome keeps such a document only where no script of it got an
 * answer that says the same. So what a list asks for leaves that out for a list,
 * whose script says it in the request: no cache writes down the answer to such a
 * request, whatever it says itself (RFC 9111, 5.2.1.5). Every other answer says
 * no-store as ever, and has Chrome give up the document whose script asked.
 */
export const unkept: MiddlewareHandler = async (c, next) => {
  await next()
  const { path } = c.req
  const said = c.res.headers.get('Cache-Control')
  if (
    said &&
    c.req.header('Cache-Control') === 'no-store' &&
    ASKED_BY_LISTS.includes(path)
  )
    c.header('Cache-Control', said.replace('no-store', 'no-cache'))
}
