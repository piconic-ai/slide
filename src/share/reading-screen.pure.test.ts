import { expect, it } from 'vitest'
import {
  nextReadingScreen,
  type ReadingAction,
  type ReadingScreen,
} from './reading-screen'

const viewer = { kind: 'viewer' } as const
const vertical = { kind: 'vertical' } as const
const closedHidden = {
  kind: 'fullscreen',
  menu: 'closed',
  paging: 'hidden',
} as const
const closedShown = { ...closedHidden, paging: 'shown' } as const
const openHidden = { ...closedHidden, menu: 'open' } as const
const openShown = { ...closedShown, menu: 'open' } as const

it.each<[string, ReadingScreen, ReadingAction['kind'], ReadingScreen]>([
  ['F49-AC3', viewer, 'open-vertical', vertical],
  ['F49-AC54', closedHidden, 'open-vertical', vertical],
  ['F49-AC54', closedShown, 'open-vertical', vertical],
  ['F49-AC54', openHidden, 'open-vertical', vertical],
  ['F49-AC54', openShown, 'open-vertical', vertical],
  ['F49-AC4', vertical, 'back', viewer],
  ['F49-AC54', closedHidden, 'back', viewer],
  ['F49-AC54', closedShown, 'back', viewer],
  ['F49-AC54', openHidden, 'back', viewer],
  ['F49-AC54', openShown, 'back', viewer],
  ['F49-AC52', vertical, 'open-fullscreen', closedHidden],
  ['F49-AC53', closedHidden, 'open-menu', openHidden],
  ['F49-AC53', closedShown, 'open-menu', openShown],
  ['F49-AC56', openHidden, 'close-menu', closedHidden],
  ['F49-AC56', openShown, 'close-menu', closedShown],
  ['F49-AC55', closedHidden, 'toggle-paging', closedShown],
  ['F49-AC55', closedShown, 'toggle-paging', closedHidden],
  ['F49-AC55', openHidden, 'toggle-paging', closedShown],
  ['F49-AC55', openShown, 'toggle-paging', closedHidden],
])(
  '%s: Given %j When the reader chooses %s Then the screen is %j',
  (_id, screen, kind, expected) => {
    expect(nextReadingScreen(screen, { kind })).toEqual(expected)
  },
)

it.each<[string, ReadingScreen, ReadingAction['kind']]>([
  ['F49-AC3', vertical, 'open-vertical'],
  ['F49-AC4', viewer, 'back'],
  ['F49-AC52', viewer, 'open-fullscreen'],
  ['F49-AC52', closedHidden, 'open-fullscreen'],
  ['F49-AC52', closedShown, 'open-fullscreen'],
  ['F49-AC52', openHidden, 'open-fullscreen'],
  ['F49-AC52', openShown, 'open-fullscreen'],
  ['F49-AC53', viewer, 'open-menu'],
  ['F49-AC53', vertical, 'open-menu'],
  ['F49-AC53', openHidden, 'open-menu'],
  ['F49-AC53', openShown, 'open-menu'],
  ['F49-AC56', viewer, 'close-menu'],
  ['F49-AC56', vertical, 'close-menu'],
  ['F49-AC56', closedHidden, 'close-menu'],
  ['F49-AC56', closedShown, 'close-menu'],
  ['F49-AC55', viewer, 'toggle-paging'],
  ['F49-AC55', vertical, 'toggle-paging'],
])(
  '%s: Given %j When the reader chooses %s Then the same screen is returned',
  (_id, screen, kind) => {
    expect(nextReadingScreen(screen, { kind })).toBe(screen)
  },
)

it('F49-AC55: Given an open menu When paging is toggled twice Then paging is restored and the menu stays closed', () => {
  const shown = nextReadingScreen(openHidden, { kind: 'toggle-paging' })
  expect(shown).toEqual(closedShown)
  expect(nextReadingScreen(shown, { kind: 'toggle-paging' })).toEqual(
    closedHidden,
  )
})

it('F49-AC55: Given visible paging When the reader leaves and reenters fullscreen Then the menu is closed and paging is hidden', () => {
  const actions: ReadingAction[] = [
    { kind: 'open-vertical' },
    { kind: 'open-fullscreen' },
  ]
  expect(actions.reduce<ReadingScreen>(nextReadingScreen, openShown)).toEqual(
    closedHidden,
  )
})

it('F49-AC54: Given the viewer When the reader opens fullscreen and returns through vertical reading Then the viewer shows', () => {
  const actions: ReadingAction[] = [
    { kind: 'open-vertical' },
    { kind: 'open-fullscreen' },
    { kind: 'open-menu' },
    { kind: 'open-vertical' },
    { kind: 'back' },
  ]
  expect(actions.reduce<ReadingScreen>(nextReadingScreen, viewer)).toEqual(
    viewer,
  )
})
