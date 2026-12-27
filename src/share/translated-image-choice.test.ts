import { afterEach, expect, test, vi } from 'vitest'
import { watchTranslatedImages } from './translated-image-client'
import { OPEN_PANEL } from './list-title-translation'
import { watchListTitleTranslation } from './list-title-translation-client'
import { createTranslationChoice } from './translation-choice-client'
import { TRANSLATION_ORIGINAL_EVENT } from './viewer-translation-events'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F50-AC254: Given a translated timeline cover, When the reader chooses original, Then the tabs receive the event and the layer disappears', async () => {
  vi.useFakeTimers()
  const remove = vi.fn()
  class Picture {
    async decode() {}
    remove = remove
  }
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => []
  }
  const image = {
    complete: true,
    naturalWidth: 10,
    parentElement: { dataset: {} },
    matches: (selector: string) => selector.endsWith('img[data-cover]'),
    closest: () => null,
    getAttribute: (name: string) =>
      name === 'src'
        ? '/covers/12345678-1234-4123-8123-123456789abc.jpg'
        : null,
    getBoundingClientRect: () => ({ top: 0, bottom: 10 }),
    after: vi.fn(),
  }
  const tabs = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector: (selector: string): unknown =>
      selector === OPEN_PANEL ? panel : null,
  })
  const panel = {
    parentElement: tabs,
    isConnected: true,
    hasAttribute: () => false,
    contains: (node: unknown) => node === image,
    querySelectorAll: (selector: string) =>
      image.matches(selector) ? [image] : [],
  }
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 100 }),
  )
  vi.stubGlobal('document', {
    documentElement: { lang: 'en' },
    querySelector: () => tabs,
  })
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => fn(0))

  const root = document.querySelector('.home-tabs')!
  const original = vi.fn()
  root.addEventListener(TRANSLATION_ORIGINAL_EVENT, original)
  const choice = createTranslationChoice()
  watchListTitleTranslation(root.querySelector(OPEN_PANEL)!, {
    mode: 'timeline',
    choice,
    onShown: vi.fn(),
    target: 'en',
    caps: { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 1000 },
  })
  watchTranslatedImages(root, true, 'en', async () => new Response())
  await vi.advanceTimersByTimeAsync(0)
  choice.dispatch({ kind: 'shown' })
  expect(image.after).toHaveBeenCalledWith(expect.any(Picture))
  expect(remove).not.toHaveBeenCalled()
  choice.dispatch({ kind: 'original' })
  expect(original).toHaveBeenCalledOnce()
  expect(remove).toHaveBeenCalledOnce()
})
