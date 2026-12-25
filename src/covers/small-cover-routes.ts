import {
  cachedEntrypointsOf,
  type CachedEntrypoints,
} from '../app/cached-entrypoints'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { serveStoredFile } from '../preview/stored-file-store'
import { parseStoredFileUrl } from '../preview/stored-file'
import {
  COVER_CACHE,
  retryLater,
  type CoverContext,
} from './cover-shared-routes'
import { takeCoverShot } from './serve-routes'
import { readExternalImage } from '../communities/external-oembed-client'
import { serviceOrigins } from '../site/service-origins'
import { NO_STORE_HEADERS, parseShotUrl } from './shot'
import {
  isOutside,
  isPixels,
  OUTSIDE_COVER_SECONDS,
  parseSmallCoverUrl,
  type SmallCoverName,
} from './small-cover'
import type { SmallCoverWidth } from './small-cover-path'
import { parseTranslatedCoverUrl } from './translated-image-shot'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'

/** WebP at this quality keeps the letters of a slide clear at 480 pixels. */
const QUALITY = 80

/** Says that there is a cover, only not a small one. */
const NOT_SMALLER = 'X-Not-Smaller'

/**
 * A cover that could not be made small is not tried again at once: for a minute
 * after a failure that may pass, and for an hour after one that will not. A
 * picture that is not read stays one, and a month's allowance that is used up
 * stays so for longer (F44-AC54).
 */
const notSmaller = (seconds: 60 | 3600) =>
  new Response(null, {
    status: 404,
    headers: {
      'Cache-Control': `public, max-age=${seconds}`,
      [NOT_SMALLER]: 'true',
    },
  })
const none = () =>
  new Response(null, { status: 404, headers: NO_STORE_HEADERS })

/**
 * The cache that keeps a cover broke off. It may have spent an allowance or
 * started a browser, so the cover is not asked for a second time.
 */
function brokenOff(error: unknown) {
  console.warn('A cover could not be read', error)
  return new Response(null, { status: 502, headers: NO_STORE_HEADERS })
}

/**
 * What the binding would say again: no picture, one with too many pixels, a
 * month's allowance that is used up, a kind of picture it does not read.
 */
const LASTING = [9412, 9413, 9422, 9520]
const lasts = (error: unknown) =>
  error instanceof Error &&
  'code' in error &&
  LASTING.includes(Number(error.code))

type WaitUntil = (work: Promise<unknown>) => void

/** A cover itself, through the cache that keeps it, and whose cover it is. */
async function coverItself(
  env: Env,
  cached: CachedEntrypoints,
  source: string,
  waitUntil: WaitUntil,
) {
  const request = new Request(source)
  const shot = parseShotUrl(source)
  if (shot)
    return {
      deploymentId: shot.deploymentId,
      answer: await (cached.CoverShots?.fetch(request) ??
        takeCoverShot(env, request)),
    }
  const file = parseStoredFileUrl(source)
  if (file)
    return {
      deploymentId: file.deploymentId,
      answer: await (cached.ContentFiles?.fetch(request) ??
        serveStoredFile(env.UPLOADS, request)),
    }
  const translated = await parseTranslatedCoverUrl(source)
  if (translated)
    return {
      deploymentId: translated.target.deploymentId,
      answer: await (cached.TranslatedCoverShots?.fetch(request) ??
        takeTranslatedCoverShot(env, request, waitUntil)),
    }
  return null
}

/** Makes a picture small, for the internal cache to keep as `kept` says. */
async function makeSmall(
  env: Env,
  bytes: Uint8Array<ArrayBuffer>,
  width: SmallCoverWidth,
  kept: Record<string, string>,
) {
  if (!isPixels(bytes)) return notSmaller(3600)
  try {
    const small = await env.IMAGES.input(new Blob([bytes]).stream())
      .transform({ width, fit: 'scale-down' })
      // Of a picture that moves, the first frame.
      .output({ format: 'image/webp', quality: QUALITY, anim: false })
    return small.response({ headers: kept })
  } catch (error) {
    console.warn('A cover could not be made small', error)
    return notSmaller(lasts(error) ? 3600 : 60)
  }
}

/**
 * The same for an image on another site, whose address is checked there as
 * every address someone else chose. A site that does not give its image is left
 * alone for an hour: each try may keep a reader waiting for ten seconds.
 */
async function takeOutsideCover(
  env: Env,
  source: string,
  width: SmallCoverWidth,
) {
  const image = await readExternalImage(source, serviceOrigins(env))
  if (!image) return notSmaller(3600)
  return makeSmall(env, image, width, {
    'Cache-Control': `public, max-age=${OUTSIDE_COVER_SECONDS}`,
  })
}

/**
 * Makes one cover small for the internal cache. Callers have already checked
 * that anyone may see it. Where the cover is not there, or not yet, what its
 * own cache said of that is given back, and is not kept a second time.
 */
export async function takeSmallCover(
  env: Env,
  cached: CachedEntrypoints,
  request: Request,
  waitUntil: WaitUntil,
): Promise<Response> {
  const asked =
    request.method === 'GET' ? parseSmallCoverUrl(request.url) : null
  if (!asked) return none()
  if (isOutside(asked.source))
    return takeOutsideCover(env, asked.source, asked.width)
  let cover: Awaited<ReturnType<typeof coverItself>>
  try {
    cover = await coverItself(env, cached, asked.source, waitUntil)
  } catch (error) {
    return brokenOff(error)
  }
  if (!cover) return none()
  const { answer, deploymentId } = cover
  // Why there is no translated cover is told in words.
  const inWords = answer.headers.get('Content-Type') === 'application/json'
  if (!answer.ok || inWords) {
    const told = new Response(answer.body, answer)
    told.headers.set('Cache-Control', 'no-store')
    return told
  }
  const bytes = new Uint8Array(await answer.arrayBuffer())
  return makeSmall(env, bytes, asked.width, {
    'Cache-Control': 'public, max-age=31536000, immutable',
    'Cache-Tag': `deployment-${deploymentId}`,
  })
}

/** Hono throws when a request has no execution context, as in tests. */
function executionContext(c: CoverContext) {
  try {
    return c.executionCtx as unknown as ExecutionContext
  } catch {
    return undefined
  }
}

/**
 * A cover made small, for a reader who may see it: what it is called, its
 * headers, and the image, which is made when it is asked for.
 */
export function smallCover(c: CoverContext, { url, tag }: SmallCoverName) {
  const internal = new Request(url)
  const ctx = executionContext(c)
  const cached = cachedEntrypointsOf(ctx)
  return {
    tag,
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': COVER_CACHE,
      'X-Content-Type-Options': 'nosniff',
      ETag: weakEtag(tag),
    },
    ask: () =>
      askSmallCover(cached, internal, () =>
        takeSmallCover(c.env, cached, internal, (work) => ctx?.waitUntil(work)),
      ),
  }
}
export type SmallCover = ReturnType<typeof smallCover>

/** What the internal cache has to say of a small cover. */
type Asked =
  | Readonly<{ kind: 'small'; image: Response }>
  /** There is a cover, only not a small one. */
  | Readonly<{ kind: 'whole' }>
  /** There is no cover, or none yet, as the cache of covers says it. */
  | Readonly<{ kind: 'none'; answer: Response }>

async function askSmallCover(
  cached: CachedEntrypoints,
  internal: Request,
  make: () => Promise<Response>,
): Promise<Asked> {
  let answer: Response
  try {
    // Without the cached entrypoint, as in tests, it is made each time.
    answer = await (cached.SmallCovers?.fetch(internal) ?? make())
  } catch (error) {
    console.warn('A small cover could not be asked for', error)
    return { kind: 'whole' }
  }
  if (answer.headers.get('Content-Type') === 'image/webp' && answer.ok)
    return { kind: 'small', image: answer }
  if (!answer.headers.has(NOT_SMALLER)) return { kind: 'none', answer }
  await answer.body?.cancel()
  return { kind: 'whole' }
}

/** A small cover from the internal cache, for a reader. */
export const smallCoverAnswer = (
  c: CoverContext,
  small: SmallCover,
  image: Response,
) =>
  c.body(image.body ?? '', 200, {
    ...small.headers,
    // Shows whether the image came from the internal cache, for operators.
    'X-Content-Cache': image.headers.get('Cf-Cache-Status') ?? 'none',
  })

/**
 * Answers with a cover made small, or leads to the cover itself where that
 * cannot be. The caller has found it to be public.
 */
export async function answerSmallCover(
  c: CoverContext,
  small: SmallCover,
  itself: string,
) {
  if (matchesIfNoneMatch(c.req.header('If-None-Match'), small.tag))
    return c.body(null, 304, small.headers)
  // Asking whether an image exists makes none.
  if (c.req.method === 'HEAD') return c.body(null, 200, small.headers)
  const asked = await small.ask()
  if (asked.kind === 'small') return smallCoverAnswer(c, small, asked.image)
  if (asked.kind === 'none') {
    const { status, headers, body } = asked.answer
    await body?.cancel()
    // Led to the cover, a reader would have it taken again at once.
    if (status >= 500) return retryLater(c, headers.get('Retry-After') ?? '60')
  }
  c.header('Cache-Control', 'no-store')
  return c.redirect(itself, 302)
}
