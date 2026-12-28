import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hearSaid, say } from './note-said-client'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F48-AC146: Given what came of something, When it is said, Then it stands for four seconds, and the next one has as long', () => {
  const show = vi.fn()
  hearSaid(show)
  say('copied')
  vi.advanceTimersByTime(3000)
  say(null)
  say('changeError')
  vi.advanceTimersByTime(3999)
  expect(show.mock.calls).toEqual([['copied'], [null], ['changeError']])
  vi.advanceTimersByTime(1)
  expect(show).toHaveBeenLastCalledWith(null)
  vi.advanceTimersByTime(9000)
  expect(show).toHaveBeenCalledTimes(4)
})

test('Given something that is being said, When the page ends, Then nothing more is shown', () => {
  const show = vi.fn()
  const deafen = hearSaid(show)
  say('copied')
  deafen()
  say('copyFailed')
  vi.advanceTimersByTime(9000)
  expect(show).toHaveBeenCalledExactlyOnceWith('copied')
})
