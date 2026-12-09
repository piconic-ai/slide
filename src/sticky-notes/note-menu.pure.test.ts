import { expect, test } from 'vitest'
import { nextMenuIndex } from './note-menu'

test.each([
  ['ArrowLeft', 0, 5, 4],
  ['ArrowUp', 0, 6, 5],
  ['ArrowDown', 5, 6, 0],
  ['ArrowRight', 4, 6, 5],
  ['ArrowDown', -1, 5, 0],
  ['ArrowUp', 0, 0, null],
  ['Tab', 2, 5, null],
] as const)(
  'Given %s from index %i among %i items, then the next index is %s',
  (key, index, count, expected) => {
    expect(nextMenuIndex(key, index, count)).toBe(expected)
  },
)
