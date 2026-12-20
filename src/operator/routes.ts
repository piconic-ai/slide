import { Hono } from 'hono'
import type { JWTVerifyGetKey } from 'jose'
import { mountFileRoutes } from '../app/file-routes'
import { siteHeaders } from '../site/middleware'
import { ACCESS_TOKEN_HEADER, verifyAccessToken } from './access'
import { accessKeys } from './access-client'
import { parseOperatorConfig, type OperatorConfig } from './config'
import { now } from './handler-shared-routes'
import type { OperatorEnv } from './operator-env'

export { OPERATOR_ROBOTS_TXT } from '../routes/@operator/robots.txt.get'

/** The operator host's settings; null when none is configured. */
export function operatorConfigOf(env: Env): OperatorConfig | null {
  const config = readOperatorConfig(env)
  // A set but unusable origin leaves no host to close, so it must be loud:
  // the host named in the Worker's routes would be answered by another app.
  if (!config && env.OPERATOR_ORIGIN)
    console.error(JSON.stringify({ event: 'operator_origin_invalid' }))
  return config
}

function readOperatorConfig(env: Env): OperatorConfig | null {
  return parseOperatorConfig({
    origin: env.OPERATOR_ORIGIN,
    teamDomain: env.ACCESS_TEAM_DOMAIN,
    audience: env.ACCESS_AUD,
    publicOrigin: env.PUBLIC_ORIGIN,
    contentOrigin: env.CONTENT_ORIGIN,
  })
}

/**
 * The app that answers on the operator host and nowhere else. Cloudflare
 * Access stands in front of the host, and every request is verified again
 * here, so a request that reached the Worker by another path is answered
 * exactly like a missing page.
 */
export function operatorApp(
  config: OperatorConfig,
  keysOf: (issuer: string) => JWTVerifyGetKey = accessKeys,
  table?: Parameters<typeof mountFileRoutes>[2],
) {
  const app = new Hono<OperatorEnv>()
  // This runs outside the baseline headers, so what it sets is not
  // overwritten by them.
  app.use(async (c, next) => {
    await next()
    // Nothing here may be listed by a search engine or kept by a cache.
    c.res.headers.set('X-Robots-Tag', 'noindex, nofollow')
    c.res.headers.set('Cache-Control', 'private, no-store')
    // The baseline policy sends no referrer at all, and a browser then
    // posts a form with `Origin: null`, which the origin check below would
    // refuse. Within this origin the origin is sent. Nothing leaves it.
    c.res.headers.set('Referrer-Policy', 'same-origin')
  })
  app.use(siteHeaders)
  app.notFound((c) => c.text('Not found', 404))
  app.onError((error, c) => {
    console.error(JSON.stringify({ event: 'operator_error', name: error.name }))
    return c.text('Internal error', 500)
  })
  // The shared registrar is typed for the main app. Only operator rows run here.
  const target = app as unknown as Parameters<typeof mountFileRoutes>[0]
  mountFileRoutes(target, 'early', table, 'operator')
  app.use(async (c, next) => {
    if (!config.access) return c.notFound()
    const result = await verifyAccessToken(
      c.req.header(ACCESS_TOKEN_HEADER),
      config.access,
      keysOf(config.access.issuer),
      now(),
    )
    if (result.kind === 'denied') {
      console.warn(
        JSON.stringify({
          event: 'operator_access_denied',
          reason: result.reason,
        }),
      )
      return c.notFound()
    }
    c.set('operator', result.operator)
    c.set('config', config)
    await next()
  })
  mountFileRoutes(target, 'main', table, 'operator')
  return app
}
