import { Hono, type Context } from 'hono'
import { mountFileRoutes } from '../app/file-routes'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import type { Lang } from './i18n'
import { homeCacheKey } from './home-cache'
import { cachedEntrypointsOf } from '../app/cached-entrypoints'
import { readHomeGeneration } from './home-generation-store'

let homeApp: Hono<{ Bindings: Env }> | undefined

/** Mounted only by the named entrypoint; the public gateway never routes here. */
export const anonymousHome = {
  fetch(request: Request, env: Env) {
    if (!homeApp) {
      const app = new Hono<{ Bindings: Env }>()
      const target = app as unknown as Parameters<typeof mountFileRoutes>[0]
      mountFileRoutes(target, 'main', undefined, 'home')
      homeApp = app
    }
    return homeApp.fetch(request, env)
  },
}

export async function sharedHomeResponse<E extends { Bindings: Env }>(
  c: Context<E>,
  lang: Lang,
) {
  const build = c.env.WORKER_VERSION?.id
  if (!build) return null
  try {
    const cache = cachedEntrypointsOf(
      c.executionCtx as unknown as ExecutionContext,
    ).AnonymousHome
    if (!cache) return null
    const generation = await readHomeGeneration(c.env.DB)
    if (!generation) return null
    const key = homeCacheKey(c.env.PUBLIC_ORIGIN, build, lang, generation)
    const response = await cache.fetch(new Request(key))
    if (response.status !== 200 || response.headers.has('Set-Cookie')) {
      await response.body?.cancel()
      return null
    }
    const headers = new Headers(response.headers)
    const tag = [build, lang, generation].join('.')
    headers.set('ETag', weakEtag(tag))
    headers.set('Cache-Control', 'no-cache')
    headers.set('X-Home-Cache', headers.get('Cf-Cache-Status') ?? 'none')
    for (const name of [
      'Age',
      'Cf-Cache-Status',
      'CDN-Cache-Control',
      'Cloudflare-CDN-Cache-Control',
    ])
      headers.delete(name)
    const matched = matchesIfNoneMatch(c.req.header('If-None-Match'), tag)
    if (matched || c.req.method === 'HEAD') {
      await response.body?.cancel()
      return new Response(null, { status: matched ? 304 : 200, headers })
    }
    return new Response(response.body, { headers })
  } catch {
    // Missing generation during rollout, an unavailable cache, or no Worker context.
    return null
  }
}
