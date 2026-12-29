import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import {
  type NoticeText,
  viewerTranslationNotice,
} from '../share/viewer-translation-notice'
import { watchArticleTranslation } from './article-translation-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function start() {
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
  const node = new Piece('月')
  const article = {
    style: { minHeight: '' },
    contains: () => true,
    querySelectorAll: () => [{ firstChild: node, childNodes: [node] }],
    getBoundingClientRect: () => ({ top: 100, bottom: 200, height: 100 }),
    hasAttribute: () => true,
    removeAttribute() {},
  }
  const viewer = {
    isConnected: true,
    contains: () => true,
    querySelector: () => article,
  } as unknown as Element
  const reply = Promise.withResolvers<string[] | null>()
  const choice = createTranslationChoice()
  const pending = new Set<NoticeText>(['article'])
  const onUntranslated = vi.fn((target: 'article') => pending.delete(target))
  const stop = watchArticleTranslation(viewer, {
    choice,
    source: { answered: () => undefined, get: () => reply.promise },
    target: 'en',
    caps: { maxSentences: 1, maxSentenceChars: 100, maxTotalChars: 100 },
    onUntranslated,
  })
  const notice = () =>
    viewerTranslationNotice(
      choice.read(),
      'hidden',
      choice.read().kind === 'auto-seen',
      pending,
    )
  return { node, reply, onUntranslated, notice, stop }
}

test('F50-AC113 F50-AC123 F50-AC278: Given only an article, When the reply arrives after the batch timeout, Then the pending article reports a translation to the mark', async () => {
  const { node, reply, onUntranslated, notice, stop } = start()
  vi.advanceTimersByTime(15_000)
  expect(node.data).toBe('月')
  expect(onUntranslated).not.toHaveBeenCalled()
  expect(notice()).toBe('reserved')
  reply.resolve(['Moon'])
  await reply.promise
  expect(node.data).toBe('Moon')
  expect(notice()).toBe('shown')
  expect(onUntranslated).not.toHaveBeenCalled()
  stop?.()
})

test('F50-AC123: Given a timed-out article, When its request finally fails, Then the reservation ends only on failure', async () => {
  const { reply, onUntranslated, notice, stop } = start()
  vi.advanceTimersByTime(15_000)
  expect(onUntranslated).not.toHaveBeenCalled()
  reply.resolve(null)
  await reply.promise
  expect(onUntranslated).toHaveBeenCalledExactlyOnceWith('article')
  expect(notice()).toBe('hidden')
  stop?.()
})
