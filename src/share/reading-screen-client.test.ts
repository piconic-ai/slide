import { expect, test, vi } from 'vitest'
import {
  createReadingHistoryPort,
  createReadingScreenEffects,
} from './reading-screen-client'

function setup() {
  const history = { pushState: vi.fn(), replaceState: vi.fn(), back: vi.fn() }
  const win = Object.assign(new EventTarget(), {
    history,
    setTimeout: vi.fn(() => 17),
    clearTimeout: vi.fn(),
  })
  const port = createReadingHistoryPort(win as unknown as Window)
  return { history, win, port }
}

test('F49-AC7: Given a scheduled fallback, When its cancellation function runs, Then the window clears that timer', () => {
  const { port, win } = setup()
  const callback = vi.fn()
  const cancel = port.after(300, callback)
  expect(win.setTimeout).toHaveBeenCalledWith(callback, 300)
  expect(win.clearTimeout).not.toHaveBeenCalled()
  cancel()
  expect(win.clearTimeout).toHaveBeenCalledWith(17)
})

test('F49-AC3: Given writable history, When push is called, Then it adds the state with an empty title and returns true', () => {
  const { history, port } = setup()
  const state = { reading: 'vertical' } as const
  expect(port.push(state)).toBe(true)
  expect(history.pushState.mock.calls).toEqual([[state, '']])
})

test('F49-AC4 F49-AC59: Given an entry whose state the page marked, When reading pushes and then switches modes, Then each entry keeps that state and adds the reading mode', () => {
  const { history, port } = setup()
  Object.assign(history, { state: { slidePage: 'p1', bfRouter: true } })
  port.push({ reading: 'vertical' })
  port.replace({ reading: 'fullscreen' })
  expect(history.pushState.mock.calls).toEqual([
    [{ slidePage: 'p1', bfRouter: true, reading: 'vertical' }, ''],
  ])
  expect(history.replaceState.mock.calls).toEqual([
    [{ slidePage: 'p1', bfRouter: true, reading: 'fullscreen' }, ''],
  ])
})

test('F48-AC162: Given a page behind the reading screen, When reading pushes, Then the browser does not scroll the page on the way back', () => {
  const { history, port } = setup()
  const seen: unknown[] = []
  Object.assign(history, {
    scrollRestoration: 'auto',
    pushState: () => seen.push(Reflect.get(history, 'scrollRestoration')),
  })
  port.push({ reading: 'vertical' })
  // It is said of the entry one comes back to.
  expect(seen).toEqual(['manual'])
})

test('F49-AC3: Given an entry whose state is not an object, When reading pushes, Then the state holds only the reading mode', () => {
  for (const state of [null, 'page', 3]) {
    const { history, port } = setup()
    Object.assign(history, { state })
    port.push({ reading: 'vertical' })
    expect(history.pushState.mock.calls).toEqual([
      [{ reading: 'vertical' }, ''],
    ])
  }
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
    observeFullscreen() {
      calls.push(['observeFullscreen'])
      return canObserve ? () => calls.push(['stopFullscreen']) : undefined
    },
    setFullscreenClass: (on) => calls.push(['setFullscreenClass', on]),
    holdAtEdges: (ground) => calls.push(['holdAtEdges', ground]),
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
  ['setFullscreenClass', false],
  ['focus', 'trigger'],
]
const openCalls = (id: number) => [
  ['observe', id],
  ['resetScroll'],
  ['setOpenClass', true],
  ['holdAtEdges', 'page'],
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
    ['setFullscreenClass', false],
  ])
})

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
    ['setFullscreenClass', false],
    ['setOpenClass', false],
    ['setFullscreenClass', false],
  ])
})

test('F49-AC4: Given a screen that never opened, When disposed, Then it clears the open class', () => {
  const { effects, calls } = setupEffects()
  effects.dispose()
  expect(calls).toEqual([
    ['setOpenClass', false],
    ['setFullscreenClass', false],
  ])
})

const fullscreen = {
  kind: 'fullscreen',
  menu: 'closed',
  paging: 'hidden',
} as const
const fullscreenCalls = [
  ['setSources', []],
  ['setOpenClass', false],
  ['observeFullscreen'],
  ['setFullscreenClass', true],
  ['holdAtEdges', 'stage'],
  ['focus', 'fullscreen-menu'],
]
test('F49-AC6 F49-AC70: Given the viewer, When switching through both modes and back, Then each observer stops before the next screen opens', () => {
  const { effects, calls } = setupEffects()
  effects.apply({ kind: 'viewer' })
  effects.apply({ kind: 'vertical' })
  effects.apply(fullscreen)
  effects.apply({ kind: 'vertical' })
  effects.apply({ kind: 'viewer' })
  expect(calls).toEqual([
    ...closedCalls,
    ...openCalls(1),
    ['unsubscribe', 1],
    ...fullscreenCalls,
    ['stopFullscreen'],
    ['setFullscreenClass', false],
    ...openCalls(2),
    ['unsubscribe', 2],
    ...closedCalls,
  ])
})
test.each([true, false])(
  'F49-AC7 F49-AC70: Given fullscreen observation availability %s, When reopening and returning to the viewer, Then each observer stops once, and the ground of the page is at the edges again',
  (available) => {
    const { effects, calls } = setupEffects(available)
    effects.apply(fullscreen)
    effects.apply(fullscreen)
    effects.apply({ kind: 'viewer' })
    const stop = available ? [['stopFullscreen']] : []
    expect(calls).toEqual([
      ...fullscreenCalls,
      ...stop,
      ...fullscreenCalls,
      ...stop,
      ...closedCalls.toSpliced(-1, 0, ['holdAtEdges', 'page']),
    ])
  },
)
test('F49-AC5 F49-AC70: Given fullscreen, When disposed twice, Then observation ends once, the ground of the page is at the edges again, and classes clear', () => {
  const { effects, calls } = setupEffects()
  effects.apply(fullscreen)
  effects.dispose()
  effects.dispose()
  const clear = [
    ['setOpenClass', false],
    ['setFullscreenClass', false],
  ]
  expect(calls).toEqual([
    ...fullscreenCalls,
    ['stopFullscreen'],
    ['holdAtEdges', 'page'],
    ...clear,
    ...clear,
  ])
})
test('F49-AC5: Given browser history, When replacing the entry, Then the state is forwarded and denied access is tolerated', () => {
  const { history, port } = setup()
  const state = { reading: 'fullscreen' } as const
  port.replace(state)
  expect(history.replaceState.mock.calls).toEqual([[state, '']])
  history.replaceState.mockImplementation(() => {
    throw new Error('Denied')
  })
  expect(() => port.replace(state)).not.toThrow()
})
