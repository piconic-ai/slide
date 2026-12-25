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

/** The sources of an `<img>`, of which the browser takes the least that will do. */
export const smallCoverSources = (cover: CoverOf) => ({
  src: smallCoverPath(cover, SMALL_COVER_WIDTHS[0]),
  srcset: SMALL_COVER_WIDTHS.map(
    (width) => `${smallCoverPath(cover, width)} ${width}w`,
  ).join(', '),
})
