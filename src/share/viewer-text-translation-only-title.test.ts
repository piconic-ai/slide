import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerText } from './viewer-text-translation-client'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('F50-AC95 F50-AC96 F50-AC116: Given only a title translation, When the tab collapses whitespace, Then the shared choice records the translation and selecting original restores both titles', async () => {
  const suffix = ' - @owner - slide.community'
  let tab = '星空' + suffix
  vi.stubGlobal('document', {
    get title() {
      return tab.replace(/[\t\n\f\r ]+/g, ' ').trim()
    },
    set title(value: string) {
      tab = value
    },
  })
  const heading = {
    textContent: '星空',
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ height: 40 }),
    removeAttribute() {},
  }
  const viewer = {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelector: (selector: string) =>
      selector.startsWith('.viewer-title h1') ? heading : null,
  } as unknown as Element
  const choice = createTranslationChoice()
  const reply = Promise.withResolvers<string[]>()
  watchViewerText(viewer, {
    choice,
    source: {
      answered: () => undefined,
      get: () => reply.promise,
      keep() {},
    },
    caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
    target: 'en',
  })
  expect(choice.read().kind).toBe('auto-unseen')
  reply.resolve(['Starry  \n Sky'])
  await reply.promise
  expect(heading.textContent).toBe('Starry  \n Sky')
  expect(document.title).toBe('Starry Sky' + suffix)
  expect(choice.read().kind).toBe('auto-seen')
  choice.dispatch({ kind: 'original' })
  expect(heading.textContent).toBe('星空')
  expect(document.title).toBe('星空' + suffix)
})
