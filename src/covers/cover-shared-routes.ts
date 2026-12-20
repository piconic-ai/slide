import type { Context } from 'hono'
import { createFactory } from 'hono/factory'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { takeCoverShot } from './serve-routes'
import { NO_STORE_HEADERS, shotTag, shotUrl, type ShotTarget } from './shot'
import { cachedEntrypointsOf } from '../app/cached-entrypoints'

/**
 * Readers revalidate every time, as for a deck's files, so a stopped or
 * replaced deck's cover is gone on the next request. The image itself is
 * kept behind this check, in the internal cache.
 */
export const COVER_CACHE = 'no-cache'

export type CoverEnv = {
  Bindings: Env
  Variables: { embeddableImage?: boolean }
}

export type CoverContext = Context<CoverEnv>

// Cover handlers mark their answer embeddable, a variable of this Env only,
// so they are defined from a factory bound to it rather than the app's.
export const { defineHandler } = createFactory<CoverEnv>()

export const notFound = (c: CoverContext) => c.body(null, 404, NO_STORE_HEADERS)

export const retryLater = (c: CoverContext, after = '60') =>
  c.body(null, 503, { ...NO_STORE_HEADERS, 'Retry-After': after })

export const readerHeaders = (target: ShotTarget) => ({
  'Content-Type': 'image/jpeg',
  'Cache-Control': COVER_CACHE,
  'X-Content-Type-Options': 'nosniff',
  ETag: weakEtag(shotTag(target)),
})

/** Hono throws when a request has no execution context, as in tests. */
export function safeExports(c: Context) {
  try {
    return cachedEntrypointsOf(c.executionCtx as unknown as ExecutionContext)
  } catch {
    return undefined
  }
}

/**
 * Asks the internal cache for an image. Requests for the same image share
 * one key, so the cache answers them with one run of the browser.
 */
export function takeShot(c: CoverContext, target: ShotTarget) {
  const internal = new Request(shotUrl(target))
  // Without the cached entrypoint, as in tests, the image is taken each time.
  const cached = safeExports(c)?.CoverShots
  return cached ? cached.fetch(internal) : takeCoverShot(c.env, internal)
}

/**
 * The image of a target the caller has found public. `whenNotTaken` answers
 * when the browser gave no image.
 */
export async function answerShot(
  c: CoverContext,
  target: ShotTarget,
  whenNotTaken: (retryAfter?: string) => Response | Promise<Response>,
) {
  const headers = readerHeaders(target)
  if (matchesIfNoneMatch(c.req.header('If-None-Match'), shotTag(target)))
    return c.body(null, 304, headers)
  // Asking whether an image exists starts no browser.
  if (c.req.method === 'HEAD') return c.body(null, 200, headers)
  const shot = await takeShot(c, target)
  if (!shot.ok) {
    await shot.body?.cancel()
    return shot.status === 404
      ? notFound(c)
      : whenNotTaken(shot.headers.get('Retry-After') ?? undefined)
  }
  return c.body(shot.body ?? '', 200, {
    ...headers,
    // Shows whether the image came from the internal cache, for operators.
    'X-Content-Cache': shot.headers.get('Cf-Cache-Status') ?? 'none',
  })
}
