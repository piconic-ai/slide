import { expect, test, vi } from 'vitest'
import { createReadingHistory } from './reading-history'
import {
  nextReadingScreen,
  type ReadingScreen,
  type ReadingAction,
} from './reading-screen'

function setup() {
  let screen: ReadingScreen = { kind: 'viewer' }
  let pop = () => {}
  const push = vi.fn(() => true)
  const replace = vi.fn()
  const back = vi.fn()
  const pending: (() => void)[] = []
  const dispatch = vi.fn((action: ReadingAction) => {
    screen = nextReadingScreen(screen, action)
  })
  const history = createReadingHistory(
    {
      push,
      replace,
      back,
      after(delay, callback) {
        expect(delay).toBe(300)
        pending.push(callback)
        return () => pending.splice(pending.indexOf(callback), 1)
      },
      subscribe(listener) {
        pop = listener
        return () => {
          pop = () => {}
        }
      },
    },
    () => screen,
    dispatch,
  )
  return {
    history,
    push,
    replace,
    back,
    dispatch,
    pop: () => pop(),
    pending,
    screen: () => screen,
  }
}
test('F49-AC3: Given the viewer, When reading opens twice, Then one entry is pushed', () => {
  const s = setup()
  s.history.open()
  s.history.open()
  expect(s.push.mock.calls).toEqual([[{ reading: 'vertical' }]])
  expect(s.screen()).toEqual({ kind: 'vertical' })
})
test('F49-AC4: Given vertical reading, When popstate follows a back request, Then reading closes', () => {
  const s = setup()
  s.history.open()
  s.history.back()
  s.history.back()
  expect(s.back).toHaveBeenCalledTimes(1)
  expect(s.screen()).toEqual({ kind: 'vertical' })
  s.pop()
  expect(s.dispatch).toHaveBeenLastCalledWith({ kind: 'back' })
  expect(s.screen()).toEqual({ kind: 'viewer' })
  s.history.open()
  s.history.back()
  expect(s.back).toHaveBeenCalledTimes(2)
})
test('F49-AC4: Given the viewer or a removed listener, When history changes, Then no action is dispatched', () => {
  const s = setup()
  s.history.back()
  s.pop()
  expect(s.back).not.toHaveBeenCalled()
  expect(s.dispatch).not.toHaveBeenCalled()
  s.history.open()
  s.history.dispose()
  s.pop()
  expect(s.screen()).toEqual({ kind: 'vertical' })
})

test('F49-AC4: Given history rejects the entry, When the reader goes back, Then the viewer returns directly', () => {
  const s = setup()
  s.push.mockReturnValue(false)
  s.history.open()
  expect(s.screen()).toEqual({ kind: 'vertical' })
  s.history.back()
  expect(s.dispatch).toHaveBeenLastCalledWith({ kind: 'back' })
  expect(s.screen()).toEqual({ kind: 'viewer' })
  expect(s.back).not.toHaveBeenCalled()
})

test('F49-AC5: Given the viewer, When switching modes or selecting the current mode, Then history and screen stay unchanged', () => {
  const s = setup()
  s.history.switchTo('fullscreen')
  s.history.switchTo('vertical')
  expect(s.dispatch).not.toHaveBeenCalled()
  s.history.open()
  s.history.switchTo('vertical')
  expect(s.replace).not.toHaveBeenCalled()
  expect(s.dispatch).toHaveBeenCalledTimes(1)
  s.history.switchTo('fullscreen')
  s.history.switchTo('fullscreen')
  expect(s.screen()).toEqual({
    kind: 'fullscreen',
    menu: 'closed',
    paging: 'hidden',
  })
  expect(s.dispatch).toHaveBeenCalledTimes(2)
  s.history.switchTo('vertical')
  expect(s.screen()).toEqual({ kind: 'vertical' })
  expect(s.replace.mock.calls).toEqual([
    [{ reading: 'fullscreen' }],
    [{ reading: 'vertical' }],
  ])
  expect(s.push).toHaveBeenCalledTimes(1)
})
test.each(['vertical', 'fullscreen'] as const)(
  'F49-AC7: Given %s reading, When back is requested twice and popstate arrives, Then one request closes reading and cancels the fallback',
  (mode) => {
    const s = setup()
    s.history.open()
    s.history.switchTo(mode)
    s.dispatch.mockClear()
    s.history.back()
    s.history.back()
    expect(s.back).toHaveBeenCalledTimes(1)
    expect(s.pending).toHaveLength(1)
    s.pop()
    expect(s.pending).toHaveLength(0)
    expect(s.dispatch).toHaveBeenCalledTimes(1)
    expect(s.dispatch).toHaveBeenLastCalledWith({ kind: 'back' })
    expect(s.screen()).toEqual({ kind: 'viewer' })
  },
)

test.each(['vertical', 'fullscreen'] as const)(
  'F49-AC7: Given %s reading, When popstate arrives after the fallback, Then reading closes once and can reopen and go back again',
  (mode) => {
    const s = setup()
    s.history.open()
    s.history.switchTo(mode)
    s.dispatch.mockClear()
    s.history.back()
    expect(s.pending).toHaveLength(1)
    s.pending.shift()!()
    expect(s.screen()).toEqual({ kind: 'viewer' })
    s.pop()
    expect(s.dispatch.mock.calls).toEqual([[{ kind: 'back' }]])
    s.history.open()
    expect(s.screen()).toEqual({ kind: 'vertical' })
    s.history.back()
    expect(s.back).toHaveBeenCalledTimes(2)
  },
)

test.each(['vertical', 'fullscreen'] as const)(
  'F49-AC7: Given a pending back request in %s, When disposed, Then the pending fallback and listener are removed',
  (mode) => {
    const s = setup()
    s.history.open()
    s.history.switchTo(mode)
    s.history.back()
    expect(s.pending).toHaveLength(1)
    s.history.dispose()
    expect(s.pending).toHaveLength(0)
    s.pop()
    expect(s.screen().kind).toBe(mode)
  },
)
