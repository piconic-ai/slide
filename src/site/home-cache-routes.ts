import { routeOf } from '@/zero/shared'
import { Hono, type Context } from 'hono'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { isLang, type Lang } from './i18n'
import { homeCacheKey } from './home-cache'
import { cachedEntrypointsOf } from '../app/cached-entrypoints'
import { readHomeGeneration } from './home-generation-store'
import { renderHome } from './home-render-routes'

/** Mounted only by the named entrypoint; the public gateway never routes here. */
export const anonymousHome = new Hono<{ Bindings: Env }>()

anonymousHome.get(
  '/_home/shared/:build/:lang/:generation',
  defineHandler({
    param: z.object({
      build: z.string(),
      lang: z.string(),
      generation: z.string(),
    }),
  })(async (c, { param }) => {
    const { build, lang, generation } = param
    if (
      build !== c.env.WORKER_VERSION?.id ||
      !isLang(lang) ||
      !/^\d+-[0-9a-f]{32}$/.test(generation)
    )
      return c.body(null, 404, { 'Cache-Control': 'no-store' })
    const { body, headers } = await renderHome(
      c,
      lang,
      new URL(routeOf('GET /'), c.env.PUBLIC_ORIGIN),
      false,
      null,
    )
    // The gateway read the requested generation before this invocation. The
    // final primary read covers every list and citation query used in the HTML.
    if (
      headers.has('Set-Cookie') ||
      (await readHomeGeneration(c.env.DB)) !== generation
    )
      return c.body(null, 409, { 'Cache-Control': 'no-store' })
    headers.set('Cache-Control', 'public, max-age=86400')
    return new Response(body(), { headers })
  }),
)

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
