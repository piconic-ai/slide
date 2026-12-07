import { expect, it } from 'vitest'
import { isLastPage } from './last-page'

it.each([
  [1, 1, true],
  [5, 5, true],
  [2, 5, false],
  [1, null, false],
  [null, null, false],
  [null, 5, false],
  [6, 5, false],
  [0, 0, false],
  [1.5, 1.5, false],
] as const)(
  'Given page %s and total %s, When checking the last page, Then it is %s',
  (page, total, last) => {
    expect(isLastPage(page, total)).toBe(last)
  },
)
