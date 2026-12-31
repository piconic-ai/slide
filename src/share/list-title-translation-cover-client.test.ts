import { afterEach, expect, test, vi } from 'vitest'
import { watchListTitleTranslation } from './list-title-translation-client'
import { createTranslationChoice } from './translation-choice-client'
import { READING_TRANSLATION_STATE_EVENT } from './viewer-translation-events'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function makeCover(hasImage: boolean, slug: string, title: string) {
  const cover = { nodeType: 3, data: title }
  const link = {
    label: title,
    getAttribute(key: string) {
      return key === 'aria-label' ? this.label : null
    },
    setAttribute(key: string, value: string) {
      if (key === 'aria-label') link.label = value
    },
  }
  const face = { hidden: true }
  const image = {
    hidden: false,
    matches: (selector: string) =>
      selector === 'img[data-cover]' ||
      selector === '.deck-cover > img[data-cover]',
  }
  const card = {
    dataset: { translationHandle: 'alice', translationSlug: slug },
    querySelector(selector: string) {
      if (selector === '.deck-cover-name') return { childNodes: [cover] }
      if (selector === 'a.card-cover.compact-slide') return link
      if (hasImage && image.matches(selector)) return image
      if (selector === 'img[data-cover]') return face
      return null
    },
    getBoundingClientRect: () => ({ top: 10, bottom: 110 }),
  }
  return {
    card,
    face,
    image,
    link,
    read: () => [cover.data, link.label],
  }
}

function setup(hasImage: boolean, second?: ReturnType<typeof makeCover>) {
  vi.useFakeTimers()
  vi.stubGlobal(
    'Node',
    class {
      static TEXT_NODE = 3
    },
  )
  const screen = Object.assign(new EventTarget(), { innerHeight: 800 })
  vi.stubGlobal('window', screen)
  const first = makeCover(hasImage, 'stars', '星')
  const cards = second ? [first.card, second.card] : [first.card]
  const grid = {
    isConnected: true,
    parentElement: {},
    querySelectorAll: () => cards,
    contains: (element: unknown) => cards.some((card) => card === element),
  }
  let notify: (target: unknown) => void
  vi.stubGlobal(
    'MutationObserver',
    class {
      observing = false
      constructor(callback: (records: unknown[]) => void) {
        notify = (target) => {
          if (this.observing) callback([{ type: 'attributes', target }])
        }
      }
      observe() {
        this.observing = true
      }
      disconnect() {
        this.observing = false
      }
    },
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  let reply = Promise.withResolvers<Response>()
  const send = vi.fn((_url: string, _init: RequestInit) => reply.promise)
  vi.stubGlobal('fetch', send)
  const choice = createTranslationChoice()
  const page = Object.assign(new EventTarget(), { querySelector: () => null })
  return {
    ...first,
    send,
    start: () =>
      watchListTitleTranslation(grid as unknown as Element, {
        choice,
        page: page as unknown as Element,
        target: 'en',
        caps: {
          maxSentences: 40,
          maxSentenceChars: 2000,
          maxTotalChars: 10000,
        },
      }),
    state: (kind: string) =>
      page.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } }),
      ),
    hover: () => notify({ matches: () => false }),
    hideImage(hidden: boolean, { image } = first) {
      image.hidden = hidden
      notify(image)
    },
    async finish(text = 'Stars') {
      reply.resolve(
        Response.json({ results: [{ translated: true, texts: [text] }] }),
      )
      reply = Promise.withResolvers<Response>()
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}

test('F50-AC147 F50-AC303 F50-AC292: Given a cover without an image, When translated and restored, Then the fallback and link label change together', async () => {
  const view = setup(false)
  view.start()
  vi.advanceTimersByTime(0)
  expect(view.read()).toEqual(['星', '星'])
  expect(JSON.parse(String(view.send.mock.calls[0][1].body))).toEqual({
    target: 'en',
    items: [{ handle: 'alice', slug: 'stars', title: '星' }],
  })
  await view.finish()
  expect(view.read()).toEqual(['Stars', 'Stars'])
  view.state('original')
  expect(view.read()).toEqual(['星', '星'])
})

test.each(['absent', 'hidden'])(
  'F50-AC147: Given a visible author avatar and a cover image that is %s, When the card appears, Then the visible title is requested and translated',
  async (state) => {
    const view = setup(state === 'hidden')
    view.image.hidden = true
    view.face.hidden = false
    view.start()
    vi.advanceTimersByTime(0)
    expect(view.send).toHaveBeenCalledOnce()
    expect(JSON.parse(String(view.send.mock.calls[0][1].body)).items).toEqual([
      { handle: 'alice', slug: 'stars', title: '星' },
    ])
    await view.finish()
    expect(view.read()).toEqual(['Stars', 'Stars'])
  },
)

test('F50-AC147 F50-AC292: Given a pending cover, When the image fails, Then the original appears and its translation is requested once', async () => {
  const view = setup(true)
  view.start()
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
  view.hideImage(true)
  expect(view.read()).toEqual(['星', '星'])
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
  await view.finish()
  expect(view.read()).toEqual(['Stars', 'Stars'])
  view.hideImage(false)
  expect(view.read()).toEqual(['星', '星'])
  expect(view.card.dataset).not.toHaveProperty('titleTranslated')
})

test('F50-AC147 F50-AC292: Given two pending covers, When both fail before the scheduled request, Then both originals appear and are requested together', () => {
  const second = makeCover(true, 'moon', '月')
  const view = setup(true, second)
  view.start()
  view.hideImage(true)
  expect(view.read()).toEqual(['星', '星'])
  view.hideImage(true, second)
  expect(second.read()).toEqual(['月', '月'])
  expect(view.send).not.toHaveBeenCalled()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
  expect(JSON.parse(String(view.send.mock.calls[0][1].body)).items).toEqual([
    { handle: 'alice', slug: 'stars', title: '星' },
    { handle: 'alice', slug: 'moon', title: '月' },
  ])
})

test('F50-AC147 F50-AC303: Given a translated cover whose image then loads, When another fallback is translated, Then only the second card is marked as translated', async () => {
  const second = makeCover(true, 'moon', '月')
  const view = setup(true, second)
  view.start()
  view.hideImage(true)
  vi.advanceTimersByTime(0)
  await view.finish()
  expect(view.read()).toEqual(['Stars', 'Stars'])
  expect(view.card.dataset).toHaveProperty('titleTranslated', '')
  view.hideImage(false)
  expect(view.read()).toEqual(['星', '星'])
  expect(view.card.dataset).not.toHaveProperty('titleTranslated')
  view.hideImage(true, second)
  vi.advanceTimersByTime(0)
  await view.finish('Moon')
  expect(second.read()).toEqual(['Moon', 'Moon'])
  expect(second.card.dataset).toHaveProperty('titleTranslated', '')
})

test('F50-AC147: Given a pending cover restored from the page cache, When its image fails, Then the resumed observer triggers one request', () => {
  const view = setup(true)
  view.start()
  window.dispatchEvent(new Event('pagehide'))
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  view.hideImage(true)
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
})

test('F50-AC147: Given a successful cover, When the preview changes and the list scrolls, Then no request is sent and the link keeps its original label', () => {
  const view = setup(true)
  view.start()
  view.hover()
  window.dispatchEvent(new Event('scroll'))
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
  expect(view.read()).toEqual(['星', '星'])
})

test('F50-AC147: Given a failed cover before mount, When it loads before the reply, Then the late translation cannot change its label', async () => {
  const view = setup(true)
  view.image.hidden = true
  view.start()
  vi.advanceTimersByTime(0)
  expect(view.send).toHaveBeenCalledOnce()
  view.hideImage(false)
  await view.finish()
  expect(view.read()).toEqual(['星', '星'])
})

test('F50-AC147: Given a different link label, When the card is registered, Then no request is sent and the label stays unchanged', () => {
  const view = setup(false)
  view.link.label = 'Other'
  view.start()
  vi.advanceTimersByTime(0)
  expect(view.send).not.toHaveBeenCalled()
  expect(view.read()).toEqual(['星', 'Other'])
})

test('F50-AC303: Given a translated fallback, When its cover loads while originals are selected, Then returning to translation keeps the original label and fallback', async () => {
  const view = setup(true)
  view.start()
  view.hideImage(true)
  vi.advanceTimersByTime(0)
  await view.finish()
  expect(view.read()).toEqual(['Stars', 'Stars'])
  view.state('original')
  view.hideImage(false)
  view.state('auto-seen')
  vi.advanceTimersByTime(0)
  expect(view.read()).toEqual(['星', '星'])
  expect(view.card.dataset).not.toHaveProperty('titleTranslated')
  expect(view.send).toHaveBeenCalledOnce()
})
