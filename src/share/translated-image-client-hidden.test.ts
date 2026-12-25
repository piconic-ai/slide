import { afterEach, expect, test, vi } from 'vitest'
import { OPEN_PANEL } from './list-title-translation'
import { watchTranslatedImages } from './translated-image-client'

const cover = '/covers/12345678-1234-4123-8123-123456789abc.jpg'
const selector =
  '.timeline-card-body a.card-cover.compact-slide .deck-cover > img[data-cover]'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F50-AC224: Given a pending English image, When its original cover is hidden before the decode finishes, Then no layer is inserted and the original is unchanged', async () => {
  vi.useFakeTimers()
  const decoded = Promise.withResolvers<void>()
  const decode = vi.fn(() => decoded.promise)
  const frames: FrameRequestCallback[] = []
  const frame = () => frames.splice(0).forEach((fn) => fn(0))
  const html = { lang: 'en' }
  const ancestor = { hidden: false, parentElement: html }
  const original = {
    src: cover,
    hidden: false,
    complete: true,
    naturalWidth: 100,
    parentElement: { dataset: { loaded: '' } },
    after: vi.fn(),
    matches: (query: string) => query === selector,
    closest: (query: string) =>
      query === '[hidden]' && ancestor.hidden ? ancestor : null,
    getAttribute(name: string) {
      return name === 'src' ? this.src : null
    },
    getBoundingClientRect: () => ({ top: 0, bottom: 10 }),
  }
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    parentElement: ancestor,
    querySelector(query: string): unknown {
      if (query === OPEN_PANEL) return panel
    },
  })
  const panel = {
    parentElement: root,
    contains: (node: unknown) => node === original,
    querySelectorAll: (query: string) =>
      original.matches(query) ? [original] : [],
  }
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => []
  }
  class Picture {
    decode = decode
    removeAttribute = vi.fn()
  }
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 100 }),
  )
  vi.stubGlobal('document', {
    documentElement: html,
    querySelector: () => root,
  })
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) =>
    frames.push(fn),
  )

  const send = async () => new Response()
  watchTranslatedImages(document.querySelector('.home-tabs')!, true, 'en', send)
  await vi.advanceTimersByTimeAsync(0)
  expect(decode).toHaveBeenCalledOnce()
  // Above the tab root, only child list changes reach the observer.
  ancestor.hidden = true
  decoded.resolve()
  await vi.advanceTimersByTimeAsync(0)
  frame()
  frame()
  expect(original.after).not.toHaveBeenCalled()
  expect(original.src).toBe(cover)
  expect(original.hidden).toBe(false)
  expect(original.parentElement.dataset).toEqual({ loaded: '' })
})
