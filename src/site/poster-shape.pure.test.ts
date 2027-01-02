import { expect, test } from 'vitest'
import {
  coverSizes,
  POSTER_SIZES,
  posterSize,
  widthDigits,
} from './poster-shape'
import { toldIn } from './test-image-sizes'

test('F44-AC40: Given a number of slides, When the poster takes its size, Then the last one that a size holds and the first of the next are told apart', () => {
  expect([2, 3, 4, 8, 9, 15, 16, 30, 31, 500].map(posterSize)).toEqual([
    0, 1, 2, 2, 3, 3, 4, 4, 5, 5,
  ])
})

const MATH = /min\(\(([\d.]+)vw - (\d+)px\) \/ (\d+), (\d+)px\)$/
const ROW = /^min\(100vw - (\d+)px, (\d+)px\)$/

/** The width a browser reads in `sizes` for a screen, as CSS works it out. */
function toldAt(sizes: string, screen: number) {
  const entry = sizes.split(/, (?=\(min-width|min\()/).find((part) => {
    const from = /^\(min-width: (\d+)px\)/.exec(part)?.[1]
    return screen >= Number(from ?? 0)
  })!
  const row = ROW.exec(entry)
  if (row) return Math.min(screen - Number(row[1]), Number(row[2]))
  const [share, less, columns, most] = (MATH.exec(entry) ?? [])
    .slice(1)
    .map(Number)
  return share === undefined
    ? Number.parseFloat(entry.replace(/^.*\) /, ''))
    : Math.min(((screen * share) / 100 - less!) / columns!, most!)
}

/** How wide a cover stands on a screen, by the rules of poster-style.ts. */
function widthAt(screen: number, slides: number, place: 'first' | 'half') {
  const { wide, middle, half } = POSTER_SIZES[posterSize(slides)]!
  const each = (room: number, columns: number) =>
    (room - 6 * (columns - 1)) / columns
  // In a row that moves sideways, beside what shows of the next.
  if (screen <= 760) return Math.min(screen - 36 - 38, 420)
  const page = Math.min(screen - 60, 1400)
  if (place === 'first') return each(page, screen < 1100 ? middle : wide)
  const between = Math.min(Math.max(32, screen * 0.044), 64)
  return each((page - between) / 2, half)
}

test.each([
  // As the first poster, of the width of the page, and as one of half of it.
  [2, 'first'],
  [2, 'half'],
  [3, 'first'],
  [3, 'half'],
  [5, 'first'],
  [5, 'half'],
  [12, 'first'],
  [58, 'first'],
  [58, 'half'],
] as const)(
  'F44-AC52: Given %i slides as %s, When a cover is wider than 240px on a screen, or in the row of a phone, Then the browser is told how wide, and else to take the small one at any density',
  (slides, place) => {
    const sizes = coverSizes(slides, place)
    for (let screen = 320; screen <= 2400; screen += 1) {
      const width = widthAt(screen, slides, place)
      const told = toldAt(sizes, screen)
      expect(
        width > 240 || screen <= 760
          ? Math.abs(told - width) < 1
          : told === 120,
        `${screen}px`,
      ).toBe(true)
    }
  },
)

test('F44-AC61: Given a poster of more than eight slides, When it is drawn, Then only the row of a phone shows a cover wide enough to choose another image', () => {
  const row = 'min(100vw - 74px, 420px)'
  for (const slides of [9, 15, 16, 30, 31, 58])
    for (const place of ['first', 'half'] as const)
      expect(coverSizes(slides, place)).toBe(`(min-width: 761px) 120px, ${row}`)
  expect(coverSizes(3, 'first')).toBe(
    `(min-width: 793px) min((100vw - 72px) / 3, 463px), (min-width: 761px) 120px, ${row}`,
  )
})

test.each([
  [1280, 720, 8, (931.6 - 18) / 4],
  [1280, 1000, 8, (985.6 - 18) / 4],
  [800, 700, 8, (520 - 18) / 4],
  [1920, 1200, 3, (1520 - 12) / 3],
  [1920, 1200, 1, (1520 - 6) / 2],
  // From edge to edge: a phone held sideways, and a tablet held upright.
  [844, 390, 1, (784 - 6) / 2],
  [820, 1180, 8, (760 - 18) / 4],
  // In the row of a phone.
  [390, 844, 1, 390 - 74],
  [740, 360, 8, 420],
])(
  'F24-AC55: Given a window of %ix%i and %i slides under a slide, When a cover is drawn, Then the browser is told its width there',
  (width, height, slides, cover) => {
    const told = toldIn(coverSizes(slides, 'slide'), width, height)
    expect(told).toBeCloseTo(cover, 0)
  },
)

test('Given the sizes, When they are read in order, Then more slides never stand in fewer columns', () => {
  for (const [n, size] of POSTER_SIZES.slice(1).entries())
    for (const place of ['wide', 'middle', 'half'] as const)
      expect(size[place]).toBeGreaterThanOrEqual(POSTER_SIZES[n]![place])
})

test.each([
  [99.99, [9, 9, 9, 9]],
  [14.03, [1, 4, undefined, 3]],
  [7, [undefined, 7, undefined, undefined]],
  [20.5, [2, undefined, 5, undefined]],
  [0.1, [undefined, undefined, 1, undefined]],
])(
  'Given a width of %d ems, When it is brought to the stylesheet, Then each digit has its attribute, and a zero has none',
  (width, digits) => {
    expect(Object.values(widthDigits(width))).toEqual(digits)
  },
)
