import { routeOf } from '@/zero/shared'
import type { Lang } from '../site/i18n'

/** Enough for 240 CSS pixels on a dense screen, and for twice that (F44-AC52). */
export const SMALL_COVER_WIDTHS = [480, 960] as const
export type SmallCoverWidth = (typeof SMALL_COVER_WIDTHS)[number]

/** Whose cover it is: a version of a deck here, or a slide a community listed. */
export type CoverOf =
  | Readonly<{
      kind: 'deployment'
      id: string
      /** The language of the reader, where the cover is kept in it (F50-AC300). */
      language?: Lang
    }>
  | Readonly<{ kind: 'external-talk'; id: number }>

/** The path of a cover made small, whichever image it is made from. */
export function smallCoverPath(cover: CoverOf, width: SmallCoverWidth) {
  if (cover.kind === 'external-talk')
    return routeOf('GET /covers/small/:width/external-talk/:id', {
      params: { width: String(width), id: String(cover.id) },
    })
  const params = { width: String(width), file: `${cover.id}.webp` }
  return cover.language
    ? routeOf('GET /covers/small/:width/:language/:file', {
        params: { ...params, language: cover.language },
      })
    : routeOf('GET /covers/small/:width/:file', { params })
}

/**
 * Where an `<img>` has a cover from: the small one, or with `sizes`, which says
 * how wide it is shown, the least of the two that will do.
 */
export function smallCoverSources(cover: CoverOf, sizes: string | null) {
  const src = smallCoverPath(cover, SMALL_COVER_WIDTHS[0])
  if (sizes === null) return { src }
  const srcset = SMALL_COVER_WIDTHS.map(
    (width) => `${smallCoverPath(cover, width)} ${width}w`,
  )
  return { src, srcset: srcset.join(', '), sizes }
}
