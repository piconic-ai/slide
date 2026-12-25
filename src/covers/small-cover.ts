import { routeOf } from '@/zero/shared'
import { z } from 'zod'

/**
 * Bumped whenever a cover made small would come out different, so old cache
 * entries are never read again.
 */
export const SMALL_COVER_REVISION = 's1'

/** Enough for 240 CSS pixels on a dense screen, and for twice that (F44-AC52). */
export const SMALL_COVER_WIDTHS = [480, 960] as const
export type SmallCoverWidth = (typeof SMALL_COVER_WIDTHS)[number]

const INTERNAL_HOST = 'https://small-covers.internal'

const parseWidth = (value: string | undefined): SmallCoverWidth | null =>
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
  const wide = parseWidth(width)
  const id = z.uuid().safeParse(/^(.+)\.webp$/.exec(file)?.[1])
  return wide && id.success ? { width: wide, deploymentId: id.data } : null
}

/**
 * The internal URL of a cover made small. It is the cache key: the width, and
 * the internal URL of the cover itself, which names bytes that never change.
 */
export const smallCoverUrl = (source: string, width: SmallCoverWidth) =>
  `${INTERNAL_HOST}/${SMALL_COVER_REVISION}/${width}/${encodeURIComponent(source)}`

/** The cover and the width an internal URL names, or null for any other URL. */
export function parseSmallCoverUrl(
  url: string,
): { source: string; width: SmallCoverWidth } | null {
  const { origin, pathname, search } = new URL(url)
  if (origin !== INTERNAL_HOST || search) return null
  const [revision, width, source, ...rest] = pathname.slice(1).split('/')
  const wide = parseWidth(width)
  if (revision !== SMALL_COVER_REVISION || !wide || !source || rest.length)
    return null
  try {
    return { source: decodeURIComponent(source), width: wide }
  } catch {
    return null
  }
}

/** Names a cover made small, for a reader's revalidation. */
export const smallCoverTag = (source: string, width: SmallCoverWidth) =>
  new URL(smallCoverUrl(source, width)).pathname.slice(1)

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
