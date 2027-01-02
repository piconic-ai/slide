import { afterEach, expect, test, vi } from 'vitest'
import { watchTranslatedImages } from './translated-image-client'

const flush = () => vi.advanceTimersByTimeAsync(0)
const scroll = () => window.dispatchEvent(new Event('scroll'))

function card(id: number, top = 0) {
  const src = `/covers/12345678-1234-4123-8123-123456789ab${id}.jpg`
  return {
    top,
    left: 0,
    url: src.replace('/covers/', '/covers/en/'),
    complete: true,
    naturalWidth: 100,
    parentElement: { dataset: {} },
    after: vi.fn(),
    matches: () => true,
    closest: () => null,
    getAttribute: (name: string) => (name === 'src' ? src : null),
    getBoundingClientRect() {
      const { top, left } = this
      return { top, bottom: top + 10, left, right: left + 10 }
    },
  }
}

function setup(...cards: ReturnType<typeof card>[]) {
  vi.useFakeTimers()
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector: () => null,
    contains: (node: unknown) => cards.some((c) => node === c),
    querySelectorAll: () => cards,
  })
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => []
  }
  const decode = vi.fn(async () => {})
  const pictures: Picture[] = []
  class Picture {
    src?: string
    decode = decode
    removeAttribute(name: string) {
      if (name === 'src') delete this.src
    }
    constructor() {
      pictures.push(this)
    }
  }
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => fn(0))
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 100, innerWidth: 100 }),
  )
  vi.stubGlobal('document', { documentElement: { lang: 'en' } })
  const gates = cards.map(() => Promise.withResolvers<Response>())
  let index = 0
  const send = vi.fn<typeof fetch>(() => gates[index++].promise)
  watchTranslatedImages(root as unknown as Element, 'en', send)
  return {
    cards,
    gates,
    decode,
    pictures,
    urls: () => send.mock.calls.map(([url]) => url),
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F50-AC322: Given two busy slots, When a body finishes after scrolling, Then only the nearest eligible operation starts', async () => {
  const [a, b, d] = [card(1), card(2), card(4, 180)]
  const c = card(3, 120)
  const v = setup(a, b, c, d)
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
  // Leave a slot free so capacity cannot mask an out-of-range decode.
  c.top = 201
  v.gates[1].resolve(new Response(null, { status: 204 }))
  await flush()
  expect(v.pictures).toHaveLength(0)
  expect(v.decode).not.toHaveBeenCalled()
})

test('F50-AC322: Given covers in a row that reaches past the screen, When the row is moved, Then the nearest to the screen are asked for, and one farther than a screen beside it is not', async () => {
  const cards = [0, 90, 180, 270, 360].map((left, n) =>
    Object.assign(card(n + 1), { left }),
  )
  const v = setup(...cards)
  const url = (n: number) => cards[n]!.url
  expect(v.urls()).toEqual([url(0), url(1)])
  for (const gate of v.gates.slice(0, 3))
    gate.resolve(new Response(null, { status: 204 }))
  await flush()
  // The fourth stands more than a screen beside it.
  expect(v.urls()).toEqual([url(0), url(1), url(2)])
  for (const each of cards) each.left -= 270
  scroll()
  expect(v.urls()).toEqual([url(0), url(1), url(2), url(3), url(4)])
})

test.each(['resolve', 'reject'])(
  'F50-AC224 F50-AC322: Given a shared download and a returning copy, When a discarded decode settles via %s, Then its source is cleared but its slot stays busy until settlement',
  async (outcome) => {
    const [a, b, copy] = [card(1), card(2), card(1)]
    const c = card(3, 150)
    const d = card(4, 180)
    const v = setup(a, b, c, d)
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
    expect(v.pictures[0].src).toBe(a.url)
    expect(v.urls()).toEqual([a.url, b.url, c.url])

    // Removing the image cancels its load, but decode is still unsettled.
    v.cards.shift()
    scroll()
    await flush()
    expect(v.pictures[0]).not.toHaveProperty('src')
    expect(v.pictures[1].src).toBe(copy.url)
    expect(v.urls()).toEqual([a.url, b.url, c.url])
    if (outcome === 'resolve') decoded.resolve()
    else decoded.reject(new Error())
    await flush()
    expect(v.urls()).toEqual([a.url, b.url, c.url, d.url])
    expect(a.after).not.toHaveBeenCalled()
  },
)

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
