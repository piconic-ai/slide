import { expect, it } from 'vitest'
import { readingWindow } from './reading-window'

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
