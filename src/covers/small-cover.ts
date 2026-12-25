import { routeOf } from '@/zero/shared'
import { z } from 'zod'
import { hexDigest } from '../uploads/stored-objects'

/**
 * Bumped whenever a cover made small would come out different, so old cache
 * entries are never read again.
 */
export const SMALL_COVER_REVISION = 's1'

/** Enough for 240 CSS pixels on a dense screen, and for twice that (F44-AC52). */
export const SMALL_COVER_WIDTHS = [480, 960] as const
export type SmallCoverWidth = (typeof SMALL_COVER_WIDTHS)[number]

const INTERNAL_HOST = 'https://small-covers.internal'

export const parseSmallWidth = (
  value: string | undefined,
): SmallCoverWidth | null =>
  SMALL_COVER_WIDTHS.find((width) => String(width) === value) ?? null

/** The path of a deployment's cover made small, whichever image its cover is. */
export const smallCoverPath = (deploymentId: string, width: SmallCoverWidth) =>
  routeOf('GET /covers/small/:width/:file', {
    params: { width: String(width), file: `${deploymentId}.webp` },
  })

/** What the last two segments of such a path name, or null. */
export function parseSmallCover(
  width: string,
  file: string,
): { width: SmallCoverWidth; deploymentId: string } | null {
  const wide = parseSmallWidth(width)
  const id = z.uuid().safeParse(/^(.+)\.webp$/.exec(file)?.[1])
  return wide && id.success ? { width: wide, deploymentId: id.data } : null
}

/**
 * How a cover made small is called: by the internal cache, and to a reader who
 * asks whether the copy at hand is still good.
 */
export type SmallCoverName = Readonly<{ url: string; tag: string }>

/**
 * The internal URL is the cache key: the width, the URL of the cover itself,
 * and for an image on another site the week. A URL of the service may say where
 * a file lies in the storage, and one of another site may be long, so a reader
 * is told only the digest.
 */
async function nameOf(
  source: string,
  width: SmallCoverWidth,
  week?: number,
): Promise<SmallCoverName> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(source),
  )
  const name = (of: string) =>
    [
      SMALL_COVER_REVISION,
      width,
      of,
      ...(week === undefined ? [] : [week]),
    ].join('/')
  return {
    url: `${INTERNAL_HOST}/${name(encodeURIComponent(source))}`,
    tag: name(hexDigest(digest)),
  }
}

/** The name of a cover the service has itself, whose URL names bytes that never change. */
export const smallCoverName = (source: string, width: SmallCoverWidth) =>
  nameOf(source, width)

/** The cover and the width an internal URL names, or null for any other URL. */
export function parseSmallCoverUrl(
  url: string,
): { source: string; width: SmallCoverWidth } | null {
  const { origin, pathname, search } = new URL(url)
  if (origin !== INTERNAL_HOST || search) return null
  const [revision, width, source, week, ...rest] = pathname.slice(1).split('/')
  const wide = parseSmallWidth(width)
  if (revision !== SMALL_COVER_REVISION || !wide || !source || rest.length)
    return null
  if (week !== undefined && !/^[0-9]+$/.test(week)) return null
  try {
    return { source: decodeURIComponent(source), width: wide }
  } catch {
    return null
  }
}

/** Whether a cover is an image on another site. */
export const isOutside = (source: string) =>
  !URL.parse(source)?.hostname.endsWith('.internal')

/** How long an image from another site is used before it is read again. */
export const OUTSIDE_COVER_SECONDS = 7 * 24 * 60 * 60

/**
 * The name of an image on another site. What is behind its address may change,
 * so it has a name of its own each week.
 */
export const outsideCoverName = (
  source: string,
  width: SmallCoverWidth,
  nowMs: number,
) => nameOf(source, width, Math.floor(nowMs / 1000 / OUTSIDE_COVER_SECONDS))

const SIGNATURES: readonly (readonly [number, string])[][] = [
  [[0, '\u00ff\u00d8\u00ff']], // JPEG
  [[0, '\u0089PNG\r\n\u001a\n']],
  [[0, 'GIF8']],
  [
    [0, 'RIFF'],
    [8, 'WEBP'],
  ],
]

/**
 * Whether the first bytes are those of a picture made of pixels. A drawing
 * (SVG) is not made smaller, and would be given out under a name that is not
 * its own; what a file is called is not trusted.
 */
export const isPixels = (head: Uint8Array): boolean =>
  SIGNATURES.some((parts) =>
    parts.every(([at, text]) =>
      [...text].every(
        (character, index) => head[at + index] === character.charCodeAt(0),
      ),
    ),
  )
