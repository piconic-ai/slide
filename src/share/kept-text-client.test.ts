import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerText } from './viewer-text-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const title = '星空'
const suffix = ' - @owner - slide.community'
const translated = 'Stars'

test('F50-AC285, F50-AC116, F50-AC117: Given a page that came with a translated title, When the reader turns to the original and back, Then the heading and the tab follow at once, and nothing is asked for', () => {
  vi.useFakeTimers()
  const send = vi.fn()
  vi.stubGlobal('fetch', send)
  vi.stubGlobal('document', { title: title + suffix })
  const choice = createTranslationChoice()
  const heading = {
    textContent: translated,
    dataset: { original: title },
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ height: 40 }),
    removeAttribute() {},
  }
  const viewer = {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelector: (selector: string) =>
      selector === '.viewer-title h1[data-original]' ? heading : null,
  } as unknown as Element
  const missing: string[] = []
  const stop = watchViewerText(viewer, {
    source: createTranslationSource('/translate', 'en'),
    choice,
    caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
    target: 'en',
    onUntranslated: (target) => missing.push(target),
  })
  const read = () => [heading.textContent, document.title]
  expect(read()).toEqual([translated, translated + suffix])
  // What was there from the start needs no room kept for it.
  expect(heading.style.minHeight).toBe('')
  expect(choice.read().kind).toBe('auto-seen')
  expect(missing).toEqual(['description'])
  vi.advanceTimersByTime(10_000)
  expect(read()).toEqual([translated, translated + suffix])
  choice.dispatch({ kind: 'original' })
  expect(read()).toEqual([title, title + suffix])
  choice.dispatch({ kind: 'auto' })
  expect(read()).toEqual([translated, translated + suffix])
  stop()
  expect(read()).toEqual([translated, translated + suffix])
  expect(send).not.toHaveBeenCalled()
})
