import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F50-AC110 F50-AC112 F50-AC113: Given a stalled request, When fifteen seconds pass, Then the next batch starts and a late reply cannot release it', async () => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 800 }),
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  class Piece {
    constructor(public data: string) {}
  }
  vi.stubGlobal('Text', Piece)
  const nodes = ['星', '月', '空'].map((text) => new Piece(text))
  const spans = nodes.map((firstChild) => ({
    firstChild,
    childNodes: [firstChild],
    hasAttribute: () => false,
    setAttribute() {},
    removeAttribute: vi.fn(),
    getBoundingClientRect: () => ({ top: 100, bottom: 200 }),
  }))
  const article = {
    style: { minHeight: '' },
    contains: () => true,
    hasAttribute: () => false,
    querySelectorAll: () => spans,
    getBoundingClientRect: () => ({ height: 300 }),
  }
  const viewer = {
    isConnected: true,
    contains: () => true,
    querySelector: () => article,
  } as unknown as Element
  const replies = nodes.map(() => Promise.withResolvers<string[]>())
  const get = vi.fn<(texts: readonly string[]) => Promise<string[]>>()
  for (const reply of replies) get.mockReturnValueOnce(reply.promise)
  const stop = watchArticleTranslation(viewer, {
    source: { answered: () => undefined, get },
    choice: createTranslationChoice(),
    target: 'en',
    caps: { maxSentences: 1, maxSentenceChars: 2000, maxTotalChars: 10000 },
  })
  vi.advanceTimersByTime(4000)
  expect(spans[0].removeAttribute).toHaveBeenCalled()
  expect(nodes[0].data).toBe('星')
  vi.advanceTimersByTime(10999)
  expect(get).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1)
  expect(get).toHaveBeenNthCalledWith(2, ['月'])
  replies[0].resolve(['Star'])
  await vi.advanceTimersByTimeAsync(0)
  expect(nodes[0].data).toBe('Star')
  expect(get).toHaveBeenCalledTimes(2)
  replies[1].resolve(['Moon'])
  await vi.advanceTimersByTimeAsync(0)
  expect(nodes[1].data).toBe('Moon')
  expect(get).toHaveBeenNthCalledWith(3, ['空'])
  stop?.()
  expect(vi.getTimerCount()).toBe(0)
})
