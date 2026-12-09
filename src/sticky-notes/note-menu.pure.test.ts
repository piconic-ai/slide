import { expect, test } from 'vitest'
import { menuLift, nextMenuIndex } from './note-menu'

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

test.each([
  [350, 90, 500, 200, 0],
  [402, 90, 500, 200, 0],
  [440, 90, 500, 200, 38],
  [440, 600, 500, 200, 200],
  [500, 0, 500, 200, 0],
  [0, 90, 0, 0, 0],
])(
  'Given button bottom %i, menu height %i, viewport %i and card top %i, then lift is %i',
  (buttonBottom, menuHeight, viewportHeight, cardTop, expected) => {
    expect(
      menuLift({ buttonBottom, menuHeight, viewportHeight, cardTop, gap: 8 }),
    ).toBe(expected)
  },
)
