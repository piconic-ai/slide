import { expect, test, vi } from 'vitest'
import {
  createReadingHistoryPort,
  createReadingScreenEffects,
} from './reading-screen-client'

function setup() {
  const history = { pushState: vi.fn(), back: vi.fn() }
  const win = Object.assign(new EventTarget(), { history })
  const port = createReadingHistoryPort(win as unknown as Window)
  return { history, win, port }
}

test('F49-AC3: Given writable history, When push is called, Then it adds the state with an empty title and returns true', () => {
  const { history, port } = setup()
  const state = { reading: 'vertical' } as const
  expect(port.push(state)).toBe(true)
  expect(history.pushState.mock.calls).toEqual([[state, '']])
})

test('F49-AC4: Given pushState throws a SecurityError, When push is called, Then it returns false', () => {
  const { history, port } = setup()
  history.pushState.mockImplementation(() => {
    throw new DOMException('History access denied', 'SecurityError')
  })
  expect(port.push({ reading: 'vertical' })).toBe(false)
})

test('F49-AC4: Given a history port, When back is called, Then it requests the previous history entry', () => {
  const { history, port } = setup()
  port.back()
  expect(history.back.mock.calls).toEqual([[]])
})

test('F49-AC4: Given a popstate listener, When it subscribes and unsubscribes, Then it receives events only while subscribed', () => {
  const { win, port } = setup()
  const add = vi.spyOn(win, 'addEventListener')
  const remove = vi.spyOn(win, 'removeEventListener')
  const listener = vi.fn()
  const unsubscribe = port.subscribe(listener)
  expect(add).toHaveBeenCalledWith('popstate', listener)
  win.dispatchEvent(new Event('popstate'))
  expect(listener).toHaveBeenCalledTimes(1)

  unsubscribe()
  expect(remove).toHaveBeenCalledWith('popstate', listener)
  win.dispatchEvent(new Event('popstate'))
  expect(listener).toHaveBeenCalledTimes(1)
})

function setupEffects(canObserve = true) {
  const calls: unknown[][] = []
  let observers = 0
  const effects = createReadingScreenEffects({
    observe() {
      const id = ++observers
      calls.push(['observe', id])
      return canObserve ? () => calls.push(['unsubscribe', id]) : undefined
    },
    resetScroll: () => calls.push(['resetScroll']),
    setSources: (sources) => calls.push(['setSources', sources]),
    setOpenClass: (open) => calls.push(['setOpenClass', open]),
    focus: (target) => calls.push(['focus', target]),
  })
  return { effects, calls }
}

const closedCalls = [
  ['setSources', []],
  ['setOpenClass', false],
  ['focus', 'trigger'],
]
const openCalls = (id: number) => [
  ['observe', id],
  ['resetScroll'],
  ['setOpenClass', true],
  ['focus', 'back'],
]

test('F49-AC3: Given a closed screen, When vertical reading opens twice, Then each opening observes and resets after releasing any previous observer', () => {
  const { effects, calls } = setupEffects()
  effects.apply({ kind: 'vertical' })
  expect(calls).toEqual(openCalls(1))
  effects.apply({ kind: 'vertical' })
  effects.dispose()
  expect(calls).toEqual([
    ...openCalls(1),
    ['unsubscribe', 1],
    ...openCalls(2),
    ['unsubscribe', 2],
    ['setOpenClass', false],
  ])
})

test.each([
  { kind: 'viewer' },
  { kind: 'fullscreen', controls: 'shown' },
] as const)(
  'F49-AC4: Given vertical reading, When switching to $kind, Then the observer stops once and focus returns to the trigger',
  (screen) => {
    const { effects, calls } = setupEffects()
    effects.apply({ kind: 'vertical' })
    effects.apply(screen)
    effects.apply({ kind: 'viewer' })
    expect(calls).toEqual([
      ...openCalls(1),
      ['unsubscribe', 1],
      ...closedCalls,
      ...closedCalls,
    ])
  },
)

test('F49-AC4: Given observation is unavailable, When closing vertical reading, Then sources clear and focus returns to the trigger', () => {
  const { effects, calls } = setupEffects(false)
  effects.apply({ kind: 'vertical' })
  effects.apply({ kind: 'viewer' })
  expect(calls).toEqual([...openCalls(1), ...closedCalls])
})

test('F49-AC4: Given an open screen, When disposed twice, Then the observer stops only once', () => {
  const { effects, calls } = setupEffects()
  effects.apply({ kind: 'vertical' })
  effects.dispose()
  effects.dispose()
  expect(calls).toEqual([
    ...openCalls(1),
    ['unsubscribe', 1],
    ['setOpenClass', false],
    ['setOpenClass', false],
  ])
})

test('F49-AC4: Given a screen that never opened, When disposed, Then it clears the open class', () => {
  const { effects, calls } = setupEffects()
  effects.dispose()
  expect(calls).toEqual([['setOpenClass', false]])
})
