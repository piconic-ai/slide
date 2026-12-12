import { expect, test, vi } from 'vitest'
import { createReadingHistoryPort } from './reading-screen-client'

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
