import { expect, it } from 'vitest'
import { seekTabs } from './seek-tabs'

it.each([
  [12, 2],
  [11.99, 1],
  [13, 2],
  [0, 0],
  [-2, 0],
  [NaN, 0],
  [Infinity, 0],
])('at width %s two endpoint pages yield %s tabs', (width, count) => {
  expect(seekTabs({ pages: [1, 2], total: 2, page: null, width })).toHaveLength(
    count,
  )
})
it('merges by adjacent distance and centers a chain spanning more than 12 pixels', () => {
  expect(
    seekTabs({ pages: [6, 3, 1, 2, 2, 7, 0], total: 6, width: 50, page: 2 }),
  ).toEqual([
    { pages: [1, 2, 3], percent: 20, current: true },
    { pages: [6], percent: 100, current: false },
  ])
})
it.each([390, 1280])(
  'positions all 24 pages individually on a %ipx track',
  (width) => {
    const pages = Array.from({ length: 24 }, (_, i) => i + 1)
    expect(seekTabs({ pages, total: 24, width, page: 24 })).toEqual(
      pages.map((p) => ({
        pages: [p],
        percent: ((p - 1) / 23) * 100,
        current: p === 24,
      })),
    )
  },
)
it('places the only page at zero and hides tabs for missing pages or total', () => {
  expect(seekTabs({ pages: [1, 2], total: 1, width: 20, page: null })).toEqual([
    { pages: [1], percent: 0, current: false },
  ])
  expect(seekTabs({ pages: [1], total: null, width: 20, page: 1 })).toEqual([])
  expect(seekTabs({ pages: [], total: 1, width: 20, page: 1 })).toEqual([])
})
it('F48-AC129: stands a note past the end on the last page, together with the notes there', () => {
  expect(
    seekTabs({ pages: [2, 9, 12], total: 6, width: 500, page: 6 }),
  ).toEqual([
    { pages: [2], percent: 20, current: false },
    { pages: [6], percent: 100, current: true },
  ])
})
