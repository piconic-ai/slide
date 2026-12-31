import { Hono, type Context } from 'hono'
import { mountFileRoutes } from '../app/file-routes'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { isLang, type Lang } from './i18n'
import { homeCacheKey, type SharedPart } from './home-cache'
import type { HomeLists } from './home-content'
import { cachedEntrypointsOf } from '../app/cached-entrypoints'
import { readHomeGeneration } from './home-generation-store'
import { homeListsSchema } from './home-shared-routes'

let homeApp: Hono<{ Bindings: Env }> | undefined

/** Mounted only by the named entrypoint; the public gateway never routes here. */
export const anonymousHome = {
  fetch(request: Request, env: Env, context?: ExecutionContext) {
    if (!homeApp) {
      const app = new Hono<{ Bindings: Env }>()
      const target = app as unknown as Parameters<typeof mountFileRoutes>[0]
      mountFileRoutes(target, 'main', undefined, 'home')
      homeApp = app
    }
    return homeApp.fetch(request, env, context)
  },
}

/**
 * What the shared cache has of the current generation, or makes for it. Null
 * without a generation, a cache or a Worker's context, as in a local Worker, and
 * for a reader whom it is not for, who is looked up along with the generation.
 */
async function readShared(
  c: Context,
  lang: Lang,
  part: SharedPart,
  isFor: () => Promise<boolean> = async () => true,
) {
  const env = c.env as Env
  const build = env.WORKER_VERSION?.id
  if (!build) return null
  try {
    const cache = cachedEntrypointsOf(
      c.executionCtx as unknown as ExecutionContext,
    ).AnonymousHome
    if (!cache) return null
    const [generation, forReader] = await Promise.all([
      readHomeGeneration(env.DB),
      isFor(),
    ])
    if (!generation || !forReader) return null
    const response = await cache.fetch(
      new Request(
        homeCacheKey(env.PUBLIC_ORIGIN, build, lang, generation, part),
      ),
    )
    if (response.status === 200 && !response.headers.has('Set-Cookie'))
      return { response, tag: [build, lang, generation].join('.') }
    await response.body?.cancel()
    return null
  } catch {
    return null
  }
}

/**
 * The slides of the top page as every visitor sees them; null to read them, as
 * for a reader who sees others.
 */
export async function sharedHomeLists(
  c: Context,
  lang: Lang,
  seesAsVisitors: () => Promise<boolean>,
): Promise<HomeLists | null> {
  const shared = await readShared(c, lang, 'lists', seesAsVisitors)
  const kept = await shared?.response.json().catch(() => null)
  return homeListsSchema.safeParse(kept).data ?? null
}

/** The page of the current generation, to a visitor who may share it. */
export async function sharedHomeResponse(c: Context, lang: Lang) {
  const shared = await readShared(c, lang, 'page')
  if (!shared) return null
  const { response, tag } = shared
  const headers = new Headers(response.headers)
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
}

/**
 * Answers the entrypoint with what `make` gives, if the generation it was asked
 * for is still the current one once that is made: the final read on the primary
 * covers every query it took.
 */
export async function keepWhileCurrent(
  c: Context,
  asked: Readonly<{ build: string; lang: string; generation: string }>,
  make: (lang: Lang) => Promise<Response>,
) {
  const env = c.env as Env
  const { build, lang, generation } = asked
  if (
    build !== env.WORKER_VERSION?.id ||
    !isLang(lang) ||
    !/^\d+-[0-9a-f]{32}$/.test(generation)
  )
    return c.body(null, 404, { 'Cache-Control': 'no-store' })
  const response = await make(lang)
  if (
    response.headers.has('Set-Cookie') ||
    (await readHomeGeneration(env.DB)) !== generation
  )
    return c.body(null, 409, { 'Cache-Control': 'no-store' })
  response.headers.set('Cache-Control', 'public, max-age=86400')
  return response
}
