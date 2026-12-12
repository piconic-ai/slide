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
  const back = vi.fn()
  const dispatch = vi.fn((action: ReadingAction) => {
    screen = nextReadingScreen(screen, action)
  })
  const history = createReadingHistory(
    {
      push,
      back,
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
    back,
    dispatch,
    pop: () => pop(),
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
test('F49-AC4: Given vertical reading, When back is requested, Then only popstate closes it', () => {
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
