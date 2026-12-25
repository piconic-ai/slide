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
 * How wide a cover is on the screen, for the browser to choose its image by.
 * The gaps between them are left out: that is never too little. A screen under
 * 380px has three in a row where this says four; the least image is wide enough
 * for either.
 */
export function coverSizes(slides: number, first: boolean) {
  const { wide, middle, half, narrow } = POSTER_SIZES[posterSize(slides)]!
  const above = first
    ? `(min-width: 1100px) calc(min(100vw - 60px, 1400px) / ${wide}), (min-width: 761px) calc((100vw - 60px) / ${middle})`
    : `(min-width: 761px) calc(min(50vw - 46px, 684px) / ${half})`
  return `${above}, calc((100vw - 36px) / ${narrow})`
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
