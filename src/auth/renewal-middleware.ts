import type { MiddlewareHandler } from 'hono'
import { forOneReader } from '../site/kept-lists'
import { OWNER_COOKIE, renewedSessionCookies } from './owner-session'

/**
 * Puts a renewed session's cookie on the response, whichever way the route
 * built it (F28-AC127). Routes that return a Response of their own drop
 * headers set through the context, so this adds them after the route ran.
 */
export const carrySessionRenewal: MiddlewareHandler = async (c, next) => {
  await next()
  const cookies = renewedSessionCookies(c.req.raw)
  if (cookies.length === 0) return
  // A route that set the cookie itself (signing out, leaving) has the last
  // word; a renewal read before it must not bring the sign-in back.
  const decided = c.res.headers
    .getSetCookie()
    .some((cookie) => cookie.startsWith(`${OWNER_COOKIE}=`))
  if (decided) return
  // A fetched Response has immutable headers; a copy can take the cookie.
  const response = new Response(c.res.body, c.res)
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie)
  response.headers.set(
    'Cache-Control',
    forOneReader(response.headers.get('Cache-Control')),
  )
  // Clearing first stops Hono from copying the old cookies over the new ones.
  c.res = undefined
  c.res = response
}
