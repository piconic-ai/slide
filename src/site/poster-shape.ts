/**
 * The shape of a poster (DESIGN.md, "ポスター"), for its stylesheet and its
 * part. This file reaches the browser and reads nothing.
 */

/**
 * How many covers stand in a row, by how many slides there are at most: as wide
 * as the page, the same on a screen under 1100px, half as wide, and on one of
 * 760px or less.
 */
export const POSTER_SIZES = [
  { most: 2, wide: 2, middle: 2, half: 2, narrow: 2 },
  { most: 3, wide: 3, middle: 3, half: 3, narrow: 2 },
  { most: 8, wide: 4, middle: 4, half: 4, narrow: 3 },
  { most: 15, wide: 6, middle: 5, half: 5, narrow: 4 },
  { most: 30, wide: 8, middle: 6, half: 6, narrow: 4 },
  { most: Infinity, wide: 10, middle: 8, half: 6, narrow: 4 },
] as const

/** Which of the sizes above so many slides take. */
export const posterSize = (slides: number) =>
  POSTER_SIZES.findIndex(({ most }) => slides <= most)

/**
 * Where a poster stands: the newest of a page, as wide as the page (F44-AC40),
 * one of two in a row, or under a slide on its page, as wide as the slide
 * (F24-AC55).
 */
export type PosterPlace = 'first' | 'half' | 'slide'

/** What the page of a slide leaves free on either side of it. */
export const BESIDE_SLIDE = 'clamp(140px, 11.5vw, 200px)'

/** How wide a slide may be for all of it to stand in the window. */
export const SLIDE_BY_HEIGHT = '(100svh - 196px) * 16 / 9'

/**
 * The screens over 760px on which the page of a slide is laid out as on a phone,
 * from edge to edge: a phone held sideways, and a tablet held upright.
 */
export const EDGE_TO_EDGE = [
  '(max-height: 480px)',
  '(max-width: 1099px) and (orientation: portrait)',
] as const

/**
 * How many covers of a poster are read at once, and not only when they come
 * near: a row of the newest, as wide as the page, which every screen shows
 * first (F44-AC49).
 */
export const coversAtOnce = (slides: number, place: PosterPlace) =>
  place === 'first' ? POSTER_SIZES[posterSize(slides)]!.wide : 0

/** What stands between two covers, in pixels. */
const GAP = 6

/** The widest a cover is shown from the smaller of its images (F44-AC52). */
const SMALL = 240

/**
 * What a browser is told of a cover no wider than that: less than it is, so that
 * it takes the smaller image on a screen of up to four dots to a pixel.
 */
export const AS_SMALL = '120px'

/** One row of covers on the screens of some widths. */
type Row = Readonly<{
  /** The screens it stands on, in pixels. */
  from: number
  to: number
  /** Its own width: a share of the screen, less its margins, up to a limit. */
  share: number
  less: number
  most: number
  columns: number
}>

/** From which screen on a cover of the row has which width. */
function widthsOf({ from, to, share, less, most, columns }: Row) {
  const gaps = GAP * (columns - 1)
  const least = Math.floor(((SMALL * columns + gaps + less) * 100) / share) + 1
  const large = Math.max(from, least)
  const widest = Math.ceil((most - gaps) / columns)
  const small = [from, AS_SMALL] as const
  if (widest <= SMALL || large > to) return [small]
  const width = `min((${share}vw - ${less + gaps}px) / ${columns}, ${widest}px)`
  return large === from
    ? [[from, width] as const]
    : [[large, width] as const, small]
}

/**
 * How wide a cover is on the screen, for the browser to choose its image by. It
 * is null when no screen shows it wider than the smaller one is for: then there
 * is nothing to choose.
 */
export function coverSizes(slides: number, place: PosterPlace): string | null {
  const { wide, middle, half, narrow } = POSTER_SIZES[posterSize(slides)]!
  const page = { share: 100, less: 60, most: 1400 }
  const phone = { ...page, from: 0, to: 760, less: 36, columns: narrow }
  if (place === 'slide') {
    const slide = `min(100vw - 2 * ${BESIDE_SLIDE}, ${SLIDE_BY_HEIGHT})`
    const told = widthsOf(phone).map(([from, width]) =>
      from ? `(min-width: ${from}px) ${width}` : width,
    )
    const gaps = GAP * (wide - 1)
    return [
      ...EDGE_TO_EDGE.map(
        (screen) =>
          `(min-width: 761px) and ${screen} calc((100vw - ${page.less + gaps}px) / ${wide})`,
      ),
      `(min-width: 761px) calc((${slide} - ${gaps}px) / ${wide})`,
      ...told,
    ].join(', ')
  }
  const rows: Row[] = [
    ...(place === 'first'
      ? [
          { ...page, from: 1100, to: Infinity, columns: wide },
          { ...page, from: 761, to: 1099, columns: middle },
        ]
      : [
          // Half of the page and of what stands between two posters: 4.4vw,
          // and 64px at most (poster-style.ts).
          {
            from: 761,
            to: Infinity,
            share: 47.8,
            less: 30,
            most: 668,
            columns: half,
          },
        ]),
    phone,
  ]
  const widths = rows
    .flatMap(widthsOf)
    // The last of those that say the same holds for all of them.
    .filter(([, width], n, all) => width !== all[n + 1]?.[1])
  const least = widths.at(-1)![1]
  if (widths.length === 1 && least === AS_SMALL) return null
  const above = widths
    .slice(0, -1)
    .map(([from, width]) => `(min-width: ${from}px) ${width}`)
  return [...above, least].join(', ')
}

/**
 * The width of a name in ems (nameWidth) as the attributes that bring it to the
 * stylesheet, a digit each: the pages' policy lets no element bring a style of
 * its own.
 */
export function widthDigits(width: number) {
  const all = Math.round(width * 100)
  const digit = (place: number) => Math.floor(all / place) % 10 || undefined
  return {
    'data-tens': digit(1000),
    'data-ones': digit(100),
    'data-tenths': digit(10),
    'data-hundredths': digit(1),
  }
}
