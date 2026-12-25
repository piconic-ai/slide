import { routeOf } from '@/zero/shared'

/** Enough for 240 CSS pixels on a dense screen, and for twice that (F44-AC52). */
export const SMALL_COVER_WIDTHS = [480, 960] as const
export type SmallCoverWidth = (typeof SMALL_COVER_WIDTHS)[number]

/** Whose cover it is: a version of a deck here, or a slide a community listed. */
export type CoverOf =
  | Readonly<{ kind: 'deployment'; id: string }>
  | Readonly<{ kind: 'external-talk'; id: number }>

/** The path of a cover made small, whichever image it is made from. */
export const smallCoverPath = (cover: CoverOf, width: SmallCoverWidth) =>
  cover.kind === 'deployment'
    ? routeOf('GET /covers/small/:width/:file', {
        params: { width: String(width), file: `${cover.id}.webp` },
      })
    : routeOf('GET /covers/small/:width/external-talk/:id', {
        params: { width: String(width), id: String(cover.id) },
      })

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
