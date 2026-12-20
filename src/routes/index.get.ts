import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { getCookie } from 'hono/cookie'
import { OWNER_COOKIE } from '../auth/config'
import { currentOwner } from '../auth/owner-middleware'
import { canShareHome } from '../site/home-cache'
import { sharedHomeResponse } from '../site/home-cache-routes'
import { renderHome } from '../site/home-render-routes'
import { isMaintenance } from '../maintenance/switch'
import { langOf } from '../site/lang'
import { defineHandler, HomeEnv } from '../site/home-shared-routes'

export default defineHandler(async (c) => {
  const lang = langOf(c)
  const url = new URL(c.req.url)
  const eligible =
    !c.get('noticeShown') &&
    !isMaintenance(c.env.MAINTENANCE) &&
    canShareHome(c.req.raw, c.env.PUBLIC_ORIGIN)
  if (eligible) {
    const cached = await sharedHomeResponse(c, lang)
    if (cached) return cached
  }
  const member = Boolean(getCookie(c, OWNER_COOKIE))
  const owner = member ? await currentOwner(c, { allowSuspended: true }) : null
  const { body, headers, validatorInput } = await renderHome(
    c,
    lang,
    url,
    member,
    owner?.userId ?? null,
  )
  const revalidate = eligible && !headers.has('Set-Cookie')
  headers.set('Cache-Control', revalidate ? 'no-cache' : 'private, no-store')
  if (revalidate) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(validatorInput()),
    )
    const tag = Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    headers.set('ETag', weakEtag(tag))
    if (matchesIfNoneMatch(c.req.header('If-None-Match'), tag))
      return new Response(null, { status: 304, headers })
  }
  return new Response(body(), { headers })
})
