import { expect, it } from 'vitest'
import { readingWindow, retainReadingFrames } from './reading-window'

const input = { count: 100, scrollTop: 0, viewportHeight: 200, stride: 100 }

it.each([
  ['the top', {}, { first: 1, last: 5 }],
  ['the middle', { scrollTop: 500 }, { first: 4, last: 10 }],
  ['the end', { scrollTop: 20000 }, { first: 98, last: 100 }],
  ['one page', { count: 1 }, { first: 1, last: 1 }],
  ['9999 pages', { count: 9999, scrollTop: 500 }, { first: 4, last: 10 }],
  ['negative overscroll', { scrollTop: -250 }, { first: 1, last: 5 }],
  ['a short viewport', { viewportHeight: 20 }, { first: 1, last: 4 }],
] as const)(
  'F49-AC48: Given %s When measuring the viewport Then return the buffered page range',
  (_, overrides, expected) => {
    expect(readingWindow({ ...input, ...overrides })).toEqual(expected)
  },
)

it.each([
  { count: 0 },
  { stride: 0 },
  { viewportHeight: 0 },
  { scrollTop: NaN },
  { count: Infinity },
  { stride: NaN },
  { viewportHeight: Infinity },
])(
  'F49-AC48: Given invalid dimensions %j When measuring the viewport Then return no range',
  (overrides) => expect(readingWindow({ ...input, ...overrides })).toBeNull(),
)

const middle = { first: 20, last: 25 }

it('F49-AC51: Given no retained frames When opening a window Then keep only its pages', () => {
  expect(retainReadingFrames([], middle)).toEqual([20, 21, 22, 23, 24, 25])
})

it('F49-AC51: Given six earlier frames When showing pages 20 through 25 Then keep all twelve frames', () => {
  const pages = [1, 2, 3, 4, 5, 6, 20, 21, 22, 23, 24, 25]
  expect(retainReadingFrames(pages, middle)).toEqual(pages)
})

it('F49-AC51: Given frames on both sides When space is limited Then keep the nearest and favor the smaller page on ties', () => {
  expect(retainReadingFrames([28, 27, 26, 19, 18, 1], middle, 3)).toEqual([
    18, 19, 20, 21, 22, 23, 24, 25, 26,
  ])
})

it('F49-AC51: Given zero extra frames When retaining frames Then keep the entire window alone', () => {
  expect(retainReadingFrames([19, 26], middle, 0)).toEqual([
    20, 21, 22, 23, 24, 25,
  ])
})

it.each([
  null,
  { first: 0, last: 2 },
  { first: 2, last: 1 },
  { first: 1.5, last: 3 },
  { first: 1, last: 2.5 },
])(
  'F49-AC51: Given an absent or invalid window %j When retaining frames Then return no pages',
  (window) => {
    expect(retainReadingFrames([1, 2], window)).toEqual([])
  },
)

it('F49-AC51: Given frozen unordered input with invalid and duplicate pages When retaining frames Then return distinct valid pages in order', () => {
  const retained = Object.freeze([26, 0, -1, 1.5, NaN, 19, 26, 20])
  expect(retainReadingFrames(retained, Object.freeze(middle))).toEqual([
    19, 20, 21, 22, 23, 24, 25, 26,
  ])
})

it.each([NaN, -1, 1.5, Infinity])(
  'F49-AC51: Given an invalid extra count of %s When retaining frames Then keep the ten nearest outside pages',
  (extra) => {
    const retained = Array.from({ length: 11 }, (_, index) => index + 1)
    expect(retainReadingFrames(retained, middle, extra)).toEqual([
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 20, 21, 22, 23, 24, 25,
    ])
  },
)

it.each([6, 9, 15])(
  'F49-AC51: Given a thousand visited pages When showing %i pages Then keep the window plus ten frames',
  (size) => {
    const visited = Array.from({ length: 1000 }, (_, index) => index + 1)
    expect(
      retainReadingFrames(visited, { first: 500, last: 499 + size }),
    ).toHaveLength(size + 10)
  },
)
