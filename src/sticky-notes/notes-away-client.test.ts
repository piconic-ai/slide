import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { areAway, putAway, watchAway } from './notes-away-client'

beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

test('F48-AC122: Given notes, When they are put away and brought out, Then the browser remembers it, and the page hears of it until it ends', () => {
  const show = vi.fn()
  const stop = watchAway(show)
  expect(areAway()).toBe(false)
  putAway(true)
  expect(areAway()).toBe(true)
  putAway(false)
  expect(areAway()).toBe(false)
  stop()
  putAway(true)
  expect(show.mock.calls).toEqual([[true], [false]])
})

test('F48-AC122: Given a browser that keeps nothing, When the notes are put away, Then they are on this page, and out on the next', () => {
  const refuse = () => {
    throw new Error('denied')
  }
  vi.stubGlobal('localStorage', {
    getItem: refuse,
    setItem: refuse,
    removeItem: refuse,
  })
  const show = vi.fn()
  watchAway(show)
  putAway(true)
  expect(show).toHaveBeenCalledExactlyOnceWith(true)
  expect(areAway()).toBe(false)
})
