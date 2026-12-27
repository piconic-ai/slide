import { expect, test } from 'vitest'
import { menuPlace, nextItem } from './menu-place'

const screen = { width: 400, height: 600 }
test.each([
  [
    'with room below',
    { top: 100, bottom: 144, right: 390 },
    { right: 10, top: 148 },
  ],
  [
    'near the lower edge',
    { top: 500, bottom: 544, right: 390 },
    { right: 10, bottom: 104 },
  ],
  [
    'with room on neither side',
    { top: 90, bottom: 580, right: 390 },
    { right: 10, top: 496 },
  ],
  [
    'that went past the lower edge',
    { top: 900, bottom: 944, right: 390 },
    { right: 10, bottom: 4 },
  ],
  [
    'that went past the upper edge',
    { top: -300, bottom: -256, right: 390 },
    { right: 10, top: 4 },
  ],
  [
    'past the right edge',
    { top: 0, bottom: 44, right: 420 },
    { right: 0, top: 48 },
  ],
])(
  'F54-AC14: Given a button %s, When its menu of 100px opens, Then it stands at %j of %j',
  (_, button, place) => expect(menuPlace(button, 100, screen)).toEqual(place),
)

test('F54-AC14: Given a window lower than the menu, When it opens, Then its first items are seen', () => {
  const button = { top: 20, bottom: 64, right: 390 }
  expect(menuPlace(button, 100, { width: 400, height: 90 })).toEqual({
    right: 10,
    top: 4,
  })
})

test.each([
  ['ArrowDown', 0, 1],
  ['ArrowDown', 2, 0],
  ['ArrowDown', -1, 0],
  ['ArrowUp', 1, 0],
  ['ArrowUp', 0, 2],
  ['ArrowUp', -1, 2],
  ['Home', 2, 0],
  ['End', 0, 2],
  ['a', 1, null],
])(
  'F54-AC14: Given a menu of three items, When %s is pressed on the one at %i, Then the one at %s has the focus',
  (key, at, next) => {
    expect(nextItem(key, at, 3)).toBe(next)
    expect(nextItem(key, -1, 0)).toBeNull()
  },
)
