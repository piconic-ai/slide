import type { MiddlewareHandler } from 'hono'

/**
 * No cache writes down the answer to a request that says no-store (RFC 9111,
 * 5.2.1.5), so a page does not say it once more to one. The router asks for the
 * pages of a signed-in reader so (router-client.ts). An answer with no-store to
 * any script of a page has Chrome give the page up, and the reader who comes back
 * from a slide would not find the list as they left it (F53-AC11).
 */
export const unkept: MiddlewareHandler = async (c, next) => {
  await next()
  const { headers } = c.res
  const said = headers.get('Cache-Control')
  const isPage = headers.has('X-Service-Stylesheet')
  if (said && isPage && c.req.header('Cache-Control') === 'no-store')
    c.header('Cache-Control', said.replace('no-store', 'no-cache'))
}
