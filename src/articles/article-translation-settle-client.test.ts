import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function start(texts: string[]) {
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
  function target(held: boolean) {
    const attributes = new Set(held ? ['data-translation-hold'] : [])
    return {
      hasAttribute: (name: string) => attributes.has(name),
      setAttribute: (name: string, _value: string) => attributes.add(name),
      removeAttribute: vi.fn((name: string) => attributes.delete(name)),
      getBoundingClientRect: () => ({ top: 80, bottom: 120, height: 40 }),
    }
  }
  const spans = texts.map((text) => {
    const firstChild = new Piece(text)
    return { ...target(false), firstChild, childNodes: [firstChild] }
  })
  const article = {
    ...target(true),
    style: { minHeight: '' },
    contains: () => true,
    querySelectorAll: () => spans,
  }
  const viewer = {
    isConnected: true,
    contains: () => true,
    querySelector: () => article,
  } as unknown as Element
  const replies = texts.map(() => Promise.withResolvers<string[] | null>())
  const get = vi.fn<() => Promise<string[] | null>>()
  for (const reply of replies) get.mockReturnValueOnce(reply.promise)
  const onUntranslated = vi.fn()
  const stop = watchArticleTranslation(viewer, {
    choice: createTranslationChoice(),
    source: { answered: () => undefined, get },
    target: 'en',
    caps: { maxSentences: 1, maxSentenceChars: 100, maxTotalChars: 100 },
    onUntranslated,
  })
  return { article, onUntranslated, get, stop, replies }
}

test('F50-AC123: Given only same-language article text, When no batch qualifies, Then the hold and reservation end without a request', () => {
  const { article, get, onUntranslated } = start(['Moon'])
  expect(get).not.toHaveBeenCalled()
  expect(article.removeAttribute).toHaveBeenCalledWith('data-translation-hold')
  expect(onUntranslated).toHaveBeenCalledExactlyOnceWith('article')
})

test('F50-AC123: Given two article batches, When both replies leave the text unchanged, Then the reservation ends once after the last reply', async () => {
  const { replies, onUntranslated, stop } = start(['星', '月'])
  replies[0].resolve(['星'])
  await replies[0].promise
  expect(onUntranslated).not.toHaveBeenCalled()
  replies[1].resolve(null)
  await replies[1].promise
  window.dispatchEvent(new Event('resize'))
  expect(onUntranslated).toHaveBeenCalledExactlyOnceWith('article')
  stop?.()
})

test('F50-AC110 F50-AC123: Given four article batches, When three consecutive failures halt translation, Then the reservation ends without requesting the fourth', async () => {
  const { replies, get, onUntranslated, stop } = start(['星', '月', '空', '雲'])
  for (const reply of replies.slice(0, 3)) {
    expect(onUntranslated).not.toHaveBeenCalled()
    reply.resolve(null)
    await reply.promise
  }
  expect(get).toHaveBeenCalledTimes(3)
  expect(onUntranslated).toHaveBeenCalledExactlyOnceWith('article')
  stop?.()
})

test('F50-AC110 F50-AC123: Given three timed-out batches, When the last outstanding request fails out of order, Then the halted article releases its reservation only then', async () => {
  const { replies, get, onUntranslated, stop } = start(['星', '月', '空', '雲'])
  vi.advanceTimersByTime(45_000)
  expect(get).toHaveBeenCalledTimes(3)
  for (const index of [2, 0, 1]) {
    expect(onUntranslated).not.toHaveBeenCalled()
    replies[index].resolve(null)
    await replies[index].promise
  }
  expect(onUntranslated).toHaveBeenCalledExactlyOnceWith('article')
  stop?.()
})
