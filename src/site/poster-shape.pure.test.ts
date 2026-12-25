import { expect, test } from 'vitest'
import {
  coverSizes,
  POSTER_SIZES,
  posterSize,
  widthDigits,
} from './poster-shape'

test('F44-AC40: Given a number of slides, When the poster takes its size, Then the last one that a size holds and the first of the next are told apart', () => {
  expect([2, 3, 4, 8, 9, 15, 16, 30, 31, 500].map(posterSize)).toEqual([
    0, 1, 2, 2, 3, 3, 4, 4, 5, 5,
  ])
})

test('F44-AC52: Given a poster, When its covers are shown, Then the browser is told how wide they are where the poster stands', () => {
  expect(coverSizes(23, true)).toBe(
    '(min-width: 1100px) calc(min(100vw - 60px, 1400px) / 8), (min-width: 761px) calc((100vw - 60px) / 6), calc((100vw - 36px) / 4)',
  )
  expect(coverSizes(23, false)).toBe(
    '(min-width: 761px) calc(min(50vw - 46px, 684px) / 6), calc((100vw - 36px) / 4)',
  )
})

test('Given the sizes, When they are read in order, Then more slides never stand in fewer columns', () => {
  for (const [n, size] of POSTER_SIZES.slice(1).entries())
    for (const place of ['wide', 'middle', 'half', 'narrow'] as const)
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
