import { afterEach, expect, test, vi } from 'vitest'
import { watchTranslatedImages } from './translated-image-client'

const flush = () => vi.advanceTimersByTimeAsync(0)
const scroll = () => window.dispatchEvent(new Event('scroll'))

function card(id: number, top = 0) {
  const src = `/covers/12345678-1234-4123-8123-123456789ab${id}.jpg`
  return {
    top,
    url: src.replace('/covers/', '/covers/en/'),
    complete: true,
    naturalWidth: 100,
    parentElement: {},
    after: vi.fn(),
    matches: () => true,
    closest: () => null,
    getAttribute: () => src,
    getBoundingClientRect() {
      return { top: this.top, bottom: this.top + 10 }
    },
  }
}

function setup(...cards: ReturnType<typeof card>[]) {
  vi.useFakeTimers()
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector: (): unknown => panel,
  })
  const panel = {
    parentElement: root,
    contains: (node: unknown) => cards.some((c) => node === c),
    querySelectorAll: () => cards,
  }
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => []
  }
  const decode = vi.fn(async () => {})
  class Picture {
    decode = decode
  }
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => fn(0))
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 100 }),
  )
  vi.stubGlobal('document', {
    documentElement: { lang: 'en' },
    querySelector: () => root,
  })
  const gates = cards.map(() => Promise.withResolvers<Response>())
  let index = 0
  const send = vi.fn<typeof fetch>(() => gates[index++].promise)
  watchTranslatedImages(document.querySelector('.home-tabs')!, true, 'en', send)
  return {
    cards,
    gates,
    decode,
    urls: () => send.mock.calls.map(([url]) => url),
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F50-AC255: Given two busy slots, When a body finishes after scrolling, Then only the nearest eligible operation starts', async () => {
  const [a, b, d] = [card(1), card(2), card(4, 180)]
  const v = setup(d, card(3, 120), a, b)
  const body = Promise.withResolvers<ArrayBuffer>()
  const response = new Response()
  vi.spyOn(response, 'arrayBuffer').mockReturnValue(body.promise)
  v.gates[0].resolve(response)
  await flush()
  a.top = 201
  d.top = 0
  scroll()
  expect(v.urls()).toEqual([a.url, b.url])
  body.resolve(new ArrayBuffer(1))
  await flush()
  expect(v.urls()).toEqual([a.url, b.url, d.url])
})

test('F50-AC255: Given a shared download, When a distant card returns during contention, Then it waits for capacity without another fetch', async () => {
  const [a, b, copy] = [card(1), card(2), card(1)]
  const v = setup(a, b, card(3, 150))
  v.cards.push(copy)
  scroll()
  copy.top = 201
  const decoded = Promise.withResolvers<void>()
  v.decode.mockReturnValueOnce(decoded.promise)
  v.gates[0].resolve(new Response())
  await flush()
  copy.top = 0
  scroll()
  expect(v.decode).toHaveBeenCalledOnce()
  v.gates[1].reject(new Error())
  await flush()
  expect(copy.after).toHaveBeenCalledOnce()
  expect(a.after).not.toHaveBeenCalled()
  decoded.resolve()
  await flush()
  expect(v.urls()).toEqual([a.url, b.url, card(3).url])
})

test('F50-AC224: Given a removed subscriber, When a shared download completes, Then only the remaining card changes', async () => {
  const [a, b] = [card(1), card(1)]
  const v = setup(a, b)
  v.cards.shift()
  scroll()
  v.gates[0].resolve(new Response())
  await flush()
  expect(v.urls()).toEqual([a.url])
  expect(a.after).not.toHaveBeenCalled()
  expect(b.after).toHaveBeenCalledOnce()
})
