import { afterEach, expect, test, vi } from 'vitest'
import { watchListTitleTranslation } from './list-title-translation-client'
import { createTranslationChoice } from './translation-choice-client'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test.each([
  ['星空', 'Stars'],
  ['Custom label', 'Custom label'],
])(
  'F50-AC154: Given a loaded citation cover labelled "%s", When translated and restored, Then both titles change together, only a matching label follows and the quotation stays original',
  async (label, translatedLabel) => {
    vi.useFakeTimers()
    vi.stubGlobal('Node', { TEXT_NODE: 3 })
    const screen = Object.assign(new EventTarget(), { innerHeight: 800 })
    vi.stubGlobal('window', screen)
    class Observer {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    vi.stubGlobal('MutationObserver', Observer)
    vi.stubGlobal('IntersectionObserver', Observer)
    const title = { nodeType: 3, data: '星空' }
    const cover = { ...title }
    const link = {
      label,
      getAttribute(key: string) {
        return key === 'aria-label' ? this.label : null
      },
      setAttribute(key: string, value: string) {
        if (key === 'aria-label') link.label = value
      },
    }
    const own = { nodeType: 3, data: 'Cites this person’s “夜空”' }
    const line = {
      childNodes: [own],
      attributes: new Map<string, string>(),
      getAttribute(key: string) {
        return this.attributes.get(key) ?? null
      },
      setAttribute(key: string, value: string) {
        line.attributes.set(key, value)
      },
    }
    const originalLine = {
      ...line,
      childNodes: [{ ...own }],
      attributes: new Map(),
    }
    const attributes = new Set([HOLD_ATTRIBUTE])
    const row = {
      dataset: { translationHandle: 'bob', translationSlug: 'stars' },
      querySelector(selector: string) {
        if (selector === '.citation-title') return { childNodes: [title] }
        if (selector === '.deck-cover-name') return { childNodes: [cover] }
        if (selector === 'a.citation-cover') return link
        if (selector === '.citation-line') return line
        if (selector === '.deck-cover > img[data-cover]')
          return { hidden: false }
        return null
      },
      getBoundingClientRect: () => ({ top: 10, bottom: 110 }),
      hasAttribute: (key: string) => attributes.has(key),
      removeAttribute: (key: string) => attributes.delete(key),
    }
    const grid = {
      isConnected: true,
      contains: (element: unknown) => element === row,
      querySelectorAll: () => [row],
    }
    const choice = createTranslationChoice()
    const send = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ results: [{ translated: true, texts: ['Stars'] }] }),
    )
    vi.stubGlobal('fetch', send)
    const stop = watchListTitleTranslation(grid as unknown as Element, {
      choice,
      onShown: vi.fn(),
      target: 'en',
      caps: { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 1000 },
    })
    expect(attributes.has(HOLD_ATTRIBUTE)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(send).toHaveBeenCalledOnce()
    expect(JSON.parse(String(send.mock.calls[0][1].body))).toEqual({
      target: 'en',
      items: [{ handle: 'bob', slug: 'stars', title: '星空' }],
    })
    expect(attributes.has(HOLD_ATTRIBUTE)).toBe(false)
    expect([title.data, cover.data]).toEqual(['Stars', 'Stars'])
    expect(link.label).toBe(translatedLabel)
    expect(line).toEqual(originalLine)
    choice.dispatch({ kind: 'original' })
    expect([title.data, cover.data]).toEqual(['星空', '星空'])
    expect(link.label).toBe(label)
    expect(line).toEqual(originalLine)
    stop()
  },
)
