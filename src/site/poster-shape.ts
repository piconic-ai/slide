/**
 * The shape of a poster (DESIGN.md, "ポスター"), for its stylesheet and its
 * part. This file reaches the browser and reads nothing.
 */

/**
 * How many covers stand in a row, by how many slides there are at most: as wide
 * as the page, the same on a screen under 1100px, and half as wide. On a phone they
 * are in one row that moves sideways (`SLIDE_ROW`).
 */
export const POSTER_SIZES = [
  { most: 2, wide: 2, middle: 2, half: 2 },
  { most: 3, wide: 3, middle: 3, half: 3 },
  { most: 8, wide: 4, middle: 4, half: 4 },
  { most: 15, wide: 6, middle: 5, half: 5 },
  { most: 30, wide: 8, middle: 6, half: 6 },
  { most: Infinity, wide: 10, middle: 8, half: 6 },
] as const

/**
 * A row of slides that moves sideways, on a screen of 760px or less (F44-AC60): what
 * it leaves of the page beside a slide, for the next one to show, and how wide a
 * slide is at most.
 */
export const SLIDE_ROW = { next: 38, most: 420 } as const

/** How wide a cover is there, for the browser to choose its image by. */
export const ROW_COVER = `min(100vw - ${36 + SLIDE_ROW.next}px, ${SLIDE_ROW.most}px)`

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
 * near: those of the newest that every screen shows first. A phone shows one, and
 * the edge of the next (F44-AC49).
 */
export const coversAtOnce = (place: PosterPlace) => (place === 'first' ? 2 : 0)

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

/** How wide a cover is on the screen, for the browser to choose its image by. */
export const coverSizes = (slides: number, place: PosterPlace) =>
  [...wideCoverSizes(slides, place), ROW_COVER].join(', ')

/** The same for the screens over 760px alone. */
export function wideCoverSizes(
  slides: number,
  place: PosterPlace,
): readonly string[] {
  const { wide, middle, half } = POSTER_SIZES[posterSize(slides)]!
  const page = { share: 100, less: 60, most: 1400 }
  if (place === 'slide') {
    const slide = `min(100vw - 2 * ${BESIDE_SLIDE}, ${SLIDE_BY_HEIGHT})`
    const gaps = GAP * (wide - 1)
    return [
      ...EDGE_TO_EDGE.map(
        (screen) =>
          `(min-width: 761px) and ${screen} calc((100vw - ${page.less + gaps}px) / ${wide})`,
      ),
      `(min-width: 761px) calc((${slide} - ${gaps}px) / ${wide})`,
    ]
  }
  const rows: Row[] =
    place === 'first'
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
        ]
  return (
    rows
      .flatMap(widthsOf)
      // The last of those that say the same holds for all of them.
      .filter(([, width], n, all) => width !== all[n + 1]?.[1])
      .map(([from, width]) => `(min-width: ${from}px) ${width}`)
  )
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
