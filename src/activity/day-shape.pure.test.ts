import { expect, test } from 'vitest'
import { dayShape, shownSizes } from './day-shape'

test.each([
  [1, true, { size: 1, few: true, lead: true }],
  [2, true, { size: 1, few: true, lead: false }],
  [3, true, { size: 1, few: true, lead: true }],
  [4, true, { size: 2, few: false, lead: false }],
  [1, false, { size: 2, few: true, lead: false }],
  [8, false, { size: 2, few: false, lead: false }],
  [9, false, { size: 3, few: false, lead: false }],
])(
  'F54-AC3: Given a day of %i slides, When it is the newest: %s, Then it has the shape %j',
  (slides, newest, shape) =>
    expect(dayShape(slides, newest)).toMatchObject(shape),
)

test('F54-AC5: Given the covers of the newest day, When their widths are told, Then on a phone the first is as wide as the screen, and beside memos all are small', () => {
  const shape = dayShape(3, true)
  const wide = '(max-width: 760px) calc(100vw - 36px)'
  expect(shownSizes(shape, { memos: false, first: true })).toContain(wide)
  expect(shownSizes(shape, { memos: false, first: false })).not.toContain(wide)
  expect(shownSizes(shape, { memos: true, first: true })).toMatch(
    /^\(max-width: 760px\) 120px, /,
  )
})
