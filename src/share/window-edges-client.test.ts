import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { holdAtEdges } from './window-edges-client'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F49-AC70: Given slides that come to fill the window and leave it at once, When the edges are held, Then each ground is there, the last one for a moment more', () => {
  const edges = { hidden: true, dataset: {} as DOMStringMap }
  vi.stubGlobal('document', { querySelector: () => edges })
  holdAtEdges('stage')
  expect(edges).toEqual({ hidden: false, dataset: { ground: 'stage' } })
  vi.advanceTimersByTime(200)
  holdAtEdges('page')
  vi.advanceTimersByTime(200)
  expect(edges).toEqual({ hidden: false, dataset: { ground: 'page' } })
  vi.runAllTimers()
  expect(edges.hidden).toBe(true)
})

test('F49-AC70: Given a page that has left the screen, When its slides leave the window, Then nothing is held', () => {
  vi.stubGlobal('document', { querySelector: () => null })
  expect(() => holdAtEdges('page')).not.toThrow()
  expect(vi.getTimerCount()).toBe(0)
})
