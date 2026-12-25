import { afterEach, expect, test, vi } from 'vitest'
import { watchTranslatedImages } from './translated-image-client'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('F50-AC224 F50-AC255: Given two Japanese covers sharing a request, When the language changes during decode, Then neither late layer is inserted', async () => {
  vi.useFakeTimers()
  const html = { lang: 'ja' }
  const src = '/covers/12345678-1234-4123-8123-123456789abc.jpg'
  const after = vi.fn()
  const card = () => ({
    complete: true,
    naturalWidth: 100,
    parentElement: {},
    after,
    matches: () => true,
    closest: () => null,
    getAttribute: (name: string) => (name === 'src' ? src : null),
    getBoundingClientRect: () => ({ top: 0, bottom: 10 }),
  })
  const cards = [card(), card()]
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector: (): unknown => panel,
  })
  const panel = {
    parentElement: root,
    contains: () => true,
    querySelectorAll: () => cards,
  }
  const decoded = Promise.withResolvers<void>()
  const decode = vi.fn(() => decoded.promise)
  class Picture {
    decode = decode
    removeAttribute = vi.fn()
  }
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => []
  }
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('Image', Picture)
  const screen = Object.assign(new EventTarget(), { innerHeight: 100 })
  const doc = { documentElement: html, querySelector: () => root }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', screen)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => fn(0))
  const send = vi.fn<typeof fetch>(async () => new Response())
  const tabs = document.querySelector('.home-tabs')!
  const stop = watchTranslatedImages(tabs, true, 'ja', send)
  await vi.advanceTimersByTimeAsync(0)
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0][0]).toBe(src.replace('/covers/', '/covers/ja/'))
  expect(decode).toHaveBeenCalledTimes(2)
  html.lang = 'en'
  decoded.resolve()
  await vi.advanceTimersByTimeAsync(0)
  expect(after).not.toHaveBeenCalled()
  stop?.()
})
