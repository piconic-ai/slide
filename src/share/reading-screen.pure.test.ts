import { expect, it } from 'vitest'
import {
  CONTROLS_AUTO_HIDE_MS,
  nextReadingScreen,
  type ReadingAction,
  type ReadingScreen,
} from './reading-screen'

const viewer: ReadingScreen = { kind: 'viewer' }
const vertical: ReadingScreen = { kind: 'vertical' }
const shown: ReadingScreen = { kind: 'fullscreen', controls: 'shown' }
const hidden: ReadingScreen = { kind: 'fullscreen', controls: 'hidden' }

it.each<[string, ReadingScreen, ReadingAction['kind'], ReadingScreen]>([
  ['F49-AC3', viewer, 'open-vertical', vertical],
  ['F49-AC5', vertical, 'open-fullscreen', shown],
  ['F49-AC4', vertical, 'back', viewer],
  ['F49-AC6', shown, 'open-vertical', vertical],
  ['F49-AC7', shown, 'back', viewer],
  ['F49-AC23', shown, 'hide-controls', hidden],
  ['F49-AC6', hidden, 'open-vertical', vertical],
  ['F49-AC7', hidden, 'back', viewer],
  ['F49-AC24', hidden, 'show-controls', shown],
])(
  '%s: Given %j When the reader chooses %s Then the screen is %j',
  (_id, screen, kind, expected) => {
    expect(nextReadingScreen(screen, { kind })).toEqual(expected)
  },
)

it.each<[ReadingScreen, ReadingAction['kind']]>([
  [viewer, 'open-fullscreen'],
  [viewer, 'back'],
  [vertical, 'open-vertical'],
  [shown, 'open-fullscreen'],
  [hidden, 'open-fullscreen'],
])(
  'unchanged: Given %j When the reader chooses %s Then the same screen value is returned',
  (screen, kind) => {
    expect(nextReadingScreen(screen, { kind })).toBe(screen)
  },
)

it.each<[string, ReadingScreen, ReadingAction['kind']]>([
  ['F49-AC23', hidden, 'hide-controls'],
  ['F49-AC24', shown, 'show-controls'],
  ['F49-AC23', viewer, 'hide-controls'],
  ['F49-AC24', viewer, 'show-controls'],
  ['F49-AC23', vertical, 'hide-controls'],
  ['F49-AC24', vertical, 'show-controls'],
])(
  '%s: Given %j When %s is requested Then the same screen is returned',
  (_id, screen, kind) => {
    expect(nextReadingScreen(screen, { kind })).toBe(screen)
  },
)

it('F49-AC23: Given fullscreen controls When their display duration is read Then it is 3000 milliseconds', () => {
  expect(CONTROLS_AUTO_HIDE_MS).toBe(3000)
})

it('Given the viewer When the reader hides fullscreen controls and returns through vertical reading Then the viewer shows', () => {
  const actions: ReadingAction[] = [
    { kind: 'open-vertical' },
    { kind: 'open-fullscreen' },
    { kind: 'hide-controls' },
    { kind: 'open-vertical' },
    { kind: 'back' },
  ]
  expect(actions.reduce<ReadingScreen>(nextReadingScreen, viewer)).toEqual(
    viewer,
  )
})
