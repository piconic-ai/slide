import { defineHandler } from '@/zero/server'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { currentOwner } from '../../auth/owner-middleware'
import {
  fieldsOf,
  MAX_KEPT_QUERY_LENGTH,
  type AuthorizationRequest,
} from '../../mcp/authorization'
import { AUTHORIZE_PATH } from '../../mcp/oauth-metadata'
import { previousGrant } from '../../mcp/oauth-store'
import {
  C,
  KEPT_REQUEST_COOKIE,
  failed,
  decide,
  Fields,
  MAX_CLIENT_ID_LENGTH,
  SIGN_IN_FOR_AGENT,
  now,
  consentPage,
} from '../../mcp/oauth-consent-shared-routes'

const KEPT_SECONDS = 10 * 60

/** Keeps the checked request in a cookie and sends its author to sign in. */
function signInFirst(c: C, request: AuthorizationRequest) {
  const kept = new URLSearchParams(fieldsOf(request)).toString()
  if (kept.length > MAX_KEPT_QUERY_LENGTH) return failed(c, 'missing')
  setCookie(c, KEPT_REQUEST_COOKIE, kept, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: KEPT_SECONDS,
  })
  return c.redirect(SIGN_IN_FOR_AGENT, 303)
}

/** A request kept across a sign-in comes back as the address it had. */
function resumeKept(c: C) {
  const kept = getCookie(c, KEPT_REQUEST_COOKIE)
  deleteCookie(c, KEPT_REQUEST_COOKIE, { path: '/', secure: true })
  // Read as a query and spelled again, so whatever the cookie holds goes
  // into the address encoded.
  return kept
    ? c.redirect(`${AUTHORIZE_PATH}?${new URLSearchParams(kept)}`, 303)
    : failed(c, 'missing')
}

export default defineHandler(async (c) => {
  const fields = c.req.query()
  if (fields.client_id === undefined) return resumeKept(c)
  const decision = await decide(c, fields)
  if (decision.kind === 'untrusted') return failed(c, decision.reason)
  const owner = await currentOwner(c)
  if (!owner) return signInFirst(c, decision.request)
  const previous = await previousGrant(
    c.env.DB,
    decision.request.clientId,
    owner.userId,
    now(),
  )
  return consentPage(c, decision.request, owner, previous)
})
