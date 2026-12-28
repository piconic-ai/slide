import { expect, test } from 'vitest'
import { isInView, pageOfNote } from './notes-in-view'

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
  'F48-AC104, F48-AC147, F48-AC158: Given a note on %s, When the page is looked at, Then it is told whether it is there',
  (_, page, view, isThere) => {
    expect(isInView({ page }, view)).toBe(isThere)
  },
)

test('F48-AC158: Given slides that have fewer pages than before, When a note stands past the end, Then it is shown on the last page, and where they grow again on its own', () => {
  expect([4, 5, null].map((total) => pageOfNote({ page: 9 }, total))).toEqual([
    4, 5, 9,
  ])
  expect(pageOfNote({ page: 9 }, 12)).toBe(9)
  expect(pageOfNote({ page: null }, 5)).toBeNull()
})
