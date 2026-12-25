import {
  cachedEntrypointsOf,
  type CachedEntrypoints,
} from '../app/cached-entrypoints'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import { serveStoredFile } from '../preview/stored-file-store'
import { parseStoredFileUrl } from '../preview/stored-file'
import { COVER_CACHE, type CoverContext } from './cover-shared-routes'
import { takeCoverShot } from './serve-routes'
import { NO_STORE_HEADERS, parseShotUrl } from './shot'
import {
  isPixels,
  parseSmallCoverUrl,
  smallCoverTag,
  smallCoverUrl,
  type SmallCoverWidth,
} from './small-cover'
import { parseTranslatedCoverUrl } from './translated-image-shot'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'

/** WebP at this quality keeps the letters of a slide clear at 480 pixels. */
const QUALITY = 80

/** Says that there is a cover, only not a small one. */
const NOT_SMALLER = 'X-Not-Smaller'

/**
 * A cover that could not be made small is not tried again for an hour: a kind
 * of picture that is not read stays one, and a month's allowance that is used
 * up stays so for longer (F44-AC54).
 */
const notSmaller = () =>
  new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'public, max-age=3600', [NOT_SMALLER]: 'true' },
  })
const none = () =>
  new Response(null, { status: 404, headers: NO_STORE_HEADERS })

type WaitUntil = (work: Promise<unknown>) => void

/** The cover itself, through the cache that keeps it. */
async function coverItself(
  env: Env,
  cached: CachedEntrypoints,
  source: string,
  waitUntil: WaitUntil,
) {
  const request = new Request(source)
  if (parseShotUrl(source))
    return cached.CoverShots?.fetch(request) ?? takeCoverShot(env, request)
  if (parseStoredFileUrl(source))
    return (
      cached.ContentFiles?.fetch(request) ??
      serveStoredFile(env.UPLOADS, request)
    )
  if (await parseTranslatedCoverUrl(source))
    return (
      cached.TranslatedCoverShots?.fetch(request) ??
      takeTranslatedCoverShot(env, request, waitUntil)
    )
  return null
}

/**
 * Makes one cover small for the internal cache. Callers have already checked
 * that anyone may see it. Where the cover is not there, or not yet, what its
 * own cache said of that is given back as it is.
 */
export async function takeSmallCover(
  env: Env,
  cached: CachedEntrypoints,
  request: Request,
  waitUntil: WaitUntil,
): Promise<Response> {
  const asked =
    request.method === 'GET' ? parseSmallCoverUrl(request.url) : null
  const cover =
    asked && (await coverItself(env, cached, asked.source, waitUntil))
  if (!asked || !cover) return none()
  // Why there is no translated cover is told in words.
  const inWords = cover.headers.get('Content-Type') === 'application/json'
  if (!cover.ok || inWords) return cover
  const bytes = new Uint8Array(await cover.arrayBuffer())
  if (!isPixels(bytes)) return notSmaller()
  try {
    const small = await env.IMAGES.input(new Blob([bytes]).stream())
      .transform({ width: asked.width, fit: 'scale-down' })
      // Of a picture that moves, the first frame.
      .output({ format: 'image/webp', quality: QUALITY, anim: false })
    return small.response({
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Cache-Tag': cover.headers.get('Cache-Tag') ?? '',
      },
    })
  } catch (error) {
    console.warn('A cover could not be made small', error)
    return notSmaller()
  }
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
export function smallCover(
  c: CoverContext,
  source: string,
  width: SmallCoverWidth,
) {
  const tag = smallCoverTag(source, width)
  const internal = new Request(smallCoverUrl(source, width))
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
  if (asked.kind === 'none') await asked.answer.body?.cancel()
  c.header('Cache-Control', 'no-store')
  return c.redirect(itself, 302)
}
