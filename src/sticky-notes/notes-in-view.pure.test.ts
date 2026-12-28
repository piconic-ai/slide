import { expect, test } from 'vitest'
import { isInView, pageOfNote, scrolledTo } from './notes-in-view'

test.each([
  ['the same page', 3, { page: 3, total: 5 }, true],
  ['another page', 2, { page: 3, total: 5 }, false],
  [
    'a page of slides that do not tell how many they are',
    9,
    { page: 3, total: null },
    false,
  ],
  ['no page', null, { page: 3, total: 5 }, true],
  [
    'a page of slides that do not tell theirs',
    2,
    { page: null, total: null },
    true,
  ],
  ['a page past the end, on the last one', 9, { page: 5, total: 5 }, true],
  ['a page past the end, before the last one', 9, { page: 4, total: 5 }, false],
] as const)(
  'F48-AC104, F48-AC114, F48-AC129: Given a note on %s, When the page is looked at, Then it is told whether it is there',
  (_, page, view, isThere) => {
    expect(isInView({ page }, view)).toBe(isThere)
  },
)

test('F48-AC129: Given slides that have fewer pages than before, When a note stands past the end, Then it is shown on the last page, and where they grow again on its own', () => {
  expect([4, 5, null].map((total) => pageOfNote({ page: 9 }, total))).toEqual([
    4, 5, 9,
  ])
  expect(pageOfNote({ page: 9 }, 12)).toBe(9)
  expect(pageOfNote({ page: null }, 5)).toBeNull()
})

test.each([
  ['they are seen already', [70, 130], 0, 0],
  ['they are further down', [280, 410], 0, 222],
  ['they are further up', [70, 130], 400, 58],
  ['they are the first ones', [0, 60], 400, -12],
] as const)(
  'F48-AC114: Given notes that fit in their place, When %s, Then it is scrolled as far as that needs, however they came to be there',
  (_, [top, bottom], scrolled, to) => {
    for (const isComing of [true, false])
      expect(
        scrolledTo({ top, bottom }, { scrolled, height: 200 }, isComing),
      ).toBe(to)
  },
)

test.each([
  ['above them', 0, 128, 128],
  ['at the first', 128, 128, 128],
  ['among them', 170, 128, 170],
  ['at the last', 222, 128, 222],
  ['under them', 400, 128, 222],
])(
  'F48-AC145: Given notes that do not fit, When their place is scrolled to %s, Then one who comes to them sees the first, and one who is there stays, with none but them in sight',
  (_, scrolled, whenComing, whenThere) => {
    const notes = { top: 140, bottom: 410 }
    const place = { scrolled, height: 200 }
    expect(scrolledTo(notes, place, true)).toBe(whenComing)
    expect(scrolledTo(notes, place, false)).toBe(whenThere)
  },
)
