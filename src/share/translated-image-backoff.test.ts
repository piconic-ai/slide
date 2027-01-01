import { afterEach, expect, test, vi } from 'vitest'
import { watchTranslatedImages } from './translated-image-client'
import { TRANSLATION_ORIGINAL_EVENT } from './viewer-translation-events'

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const scroll = () => window.dispatchEvent(new Event('scroll'))
const busy = () =>
  new Response(null, { status: 503, headers: { 'Retry-After': '1' } })

function card(id = 1) {
  return {
    src: `/covers/12345678-1234-4123-8123-123456789ab${id}.jpg`,
    top: 0,
    complete: true,
    naturalWidth: 100,
    parentElement: { dataset: {} },
    after: vi.fn(),
    matches: () => true,
    closest: (): unknown => null,
    getAttribute(name: string) {
      return name === 'src' ? this.src : null
    },
    getBoundingClientRect() {
      return { top: this.top, bottom: this.top + 10, left: 0, right: 10 }
    },
  }
}

function setup(language: 'ja' | 'en' = 'en', cards = [card()]) {
  vi.useFakeTimers()
  const html = { lang: language }
  /** What the covers are in, which may not be shown. */
  const panel = { hidden: false, contains: () => true }
  const root = Object.assign(new EventTarget(), {
    isConnected: true,
    querySelector: () => null,
    contains: (node: unknown) => cards.some((item) => item === node),
    querySelectorAll: () =>
      cards.map((item) =>
        Object.assign(item, { closest: () => (panel.hidden ? panel : null) }),
      ),
  })
  const records: object[] = []
  class Observer {
    observe() {}
    disconnect() {}
    takeRecords = () => records.splice(0)
  }
  function toggle() {
    panel.hidden = !panel.hidden
    records.push({ type: 'attributes', target: panel, attributeName: 'hidden' })
    scroll()
  }
  class Picture {
    async decode() {}
    remove() {}
  }
  vi.stubGlobal('Image', Picture)
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => fn(0))
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 100, innerWidth: 100 }),
  )
  vi.stubGlobal('document', { documentElement: html })
  const send = vi.fn<typeof fetch>(async () => busy())
  const start = () =>
    watchTranslatedImages(root as unknown as Element, language, send)
  return { cards, first: cards[0], html, panel, root, send, start, toggle }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test.each(['ja', 'en'] as const)(
  'F50-AC256: Given duplicate %s covers, When each delay expires, Then one shared fetch retries at most three times',
  async (lang) => {
    const v = setup(lang, [card(), card()])
    v.start()
    for (let count = 1; count <= 3; count++) {
      await advance(999)
      expect(v.send).toHaveBeenCalledTimes(count)
      expect(vi.getTimerCount()).toBe(1)
      await advance(1)
      expect(v.send).toHaveBeenCalledTimes(count + 1)
    }
    v.cards.push(card())
    scroll()
    await advance(1000)
    expect(v.send.mock.calls.map(([url]) => url)).toEqual(
      Array(4).fill(v.first.src.replace('/covers/', `/covers/${lang}/`)),
    )
    expect(vi.getTimerCount()).toBe(0)
    for (const image of v.cards) expect(image.after).not.toHaveBeenCalled()
  },
)

test('F50-AC256: Given a paused retry, When a cover returns before or after expiry, Then only the remaining delay applies', async () => {
  const v = setup()
  v.start()
  await advance(400)
  v.first.top = 201
  scroll()
  expect(vi.getTimerCount()).toBe(0)
  await advance(500)
  v.first.top = 0
  scroll()
  await advance(99)
  expect(v.send).toHaveBeenCalledOnce()
  await advance(1)
  expect(v.send).toHaveBeenCalledTimes(2)
  v.first.top = 201
  scroll()
  await advance(1500)
  expect(v.send).toHaveBeenCalledTimes(2)
  v.send.mockResolvedValueOnce(new Response())
  v.first.top = 0
  scroll()
  expect(v.send).toHaveBeenCalledTimes(3)
  await advance(0)
  expect(v.first.after).toHaveBeenCalledOnce()
})

test('F50-AC322 F50-AC256: Given two busy slots, When a retry becomes due, Then it waits for a free slot', async () => {
  const v = setup()
  v.start()
  await advance(0)
  const gate = Promise.withResolvers<Response>()
  v.send.mockReturnValueOnce(gate.promise)
  v.send.mockReturnValueOnce(Promise.withResolvers<Response>().promise)
  v.cards.push(card(2), card(3))
  scroll()
  await advance(1000)
  expect(v.send).toHaveBeenCalledTimes(3)
  gate.resolve(new Response(null, { status: 204 }))
  await advance(0)
  expect(v.send).toHaveBeenCalledTimes(4)
  expect(v.send.mock.calls[3][0]).toBe(v.send.mock.calls[0][0])
})

test('F50-AC256: Given a layout change without scrolling, When the timer fires, Then only a nearby copy can retry', async () => {
  const v = setup()
  v.start()
  await advance(999)
  v.first.top = 201
  await advance(1)
  expect(v.send).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  const copy = card()
  v.cards.push(copy)
  v.send.mockResolvedValueOnce(new Response())
  scroll()
  await advance(0)
  expect(v.send).toHaveBeenCalledTimes(2)
  expect(copy.after).toHaveBeenCalledOnce()
  expect(v.first.after).not.toHaveBeenCalled()
})

test('F50-AC224 F50-AC256: Given an in-flight retry, When the tab reopens, Then late responses are ignored and aborted retries count toward the limit', async () => {
  const v = setup()
  const replies = Array.from({ length: 3 }, () =>
    Promise.withResolvers<Response>(),
  )
  v.start()
  for (const reply of replies) v.send.mockReturnValueOnce(reply.promise)
  await advance(1000)
  const url = v.send.mock.calls[0][0]
  for (const [index, reply] of replies.entries()) {
    expect(v.send).toHaveBeenCalledTimes(index + 2)
    const [requested, init] = v.send.mock.calls[index + 1]
    expect(requested).toBe(url)
    v.toggle()
    expect(init?.signal?.aborted).toBe(true)
    await advance(0)
    expect(v.send).toHaveBeenCalledTimes(index + 2)
    v.toggle()
    expect(v.send).toHaveBeenCalledTimes(Math.min(index + 3, 4))
    reply.resolve(new Response())
    await advance(0)
    expect(v.first.after).not.toHaveBeenCalled()
  }
  await advance(1000)
  expect(v.send).toHaveBeenCalledTimes(4)
  expect(vi.getTimerCount()).toBe(0)
})

test('F50-AC256: Given an in-flight retry, When a cover leaves range and receives another 503, Then the next retry waits for its return', async () => {
  const v = setup()
  const reply = Promise.withResolvers<Response>()
  v.start()
  v.send.mockReturnValueOnce(reply.promise)
  await advance(1000)
  expect(v.send).toHaveBeenCalledTimes(2)
  v.first.top = 201
  scroll()
  expect(v.send.mock.calls[1][1]?.signal?.aborted).toBe(false)
  reply.resolve(busy())
  await advance(1500)
  expect(v.send).toHaveBeenCalledTimes(2)
  v.send.mockResolvedValueOnce(new Response())
  v.first.top = 0
  scroll()
  await advance(0)
  expect(v.send).toHaveBeenCalledTimes(3)
  expect(v.first.after).toHaveBeenCalledOnce()
})

test('F50-AC256 F50-AC303: Given an in-flight retry, When the reader selects original, Then the request is aborted and a late 503 cannot schedule another retry', async () => {
  const v = setup()
  const reply = Promise.withResolvers<Response>()
  v.start()
  v.send.mockReturnValueOnce(reply.promise)
  await advance(1000)
  expect(v.send).toHaveBeenCalledTimes(2)
  v.root.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
  expect(v.send.mock.calls[1][1]?.signal?.aborted).toBe(true)
  reply.resolve(busy())
  await advance(0)
  expect(vi.getTimerCount()).toBe(0)
  v.cards.push(card())
  scroll()
  await advance(1000)
  expect(v.send).toHaveBeenCalledTimes(2)
  expect(v.first.after).not.toHaveBeenCalled()
})

test('F50-AC256: Given a cover displayed after its third retry, When another card uses the same URL, Then it starts fresh with three retries available', async () => {
  const v = setup()
  v.start()
  await advance(0)
  await advance(2000)
  v.send.mockResolvedValueOnce(new Response())
  await advance(1000)
  expect(v.first.after).toHaveBeenCalledOnce()
  expect(v.send).toHaveBeenCalledTimes(4)
  const copy = card()
  v.cards.push(copy)
  scroll()
  expect(v.send).toHaveBeenCalledTimes(5)
  await advance(3000)
  expect(v.send.mock.calls.map(([url]) => url)).toEqual(
    Array(8).fill(v.send.mock.calls[0][0]),
  )
  expect(vi.getTimerCount()).toBe(0)
  expect(copy.after).not.toHaveBeenCalled()
})

test.each(['original', 'stop'])(
  'F50-AC256 F50-AC303: Given a scheduled retry, When %s is selected, Then no timer or further request remains',
  async (choice) => {
    const v = setup()
    const stop = v.start()
    await advance(999)
    expect(vi.getTimerCount()).toBe(1)
    if (choice === 'stop') stop?.()
    else v.root.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
    expect(vi.getTimerCount()).toBe(0)
    v.cards.push(card(2))
    scroll()
    await advance(1001)
    expect(v.send).toHaveBeenCalledOnce()
  },
)

test.each(['language', 'tab', 'source', 'slot'])(
  'F50-AC224 F50-AC256: Given a scheduled retry, When the %s changes, Then the stale reservation cannot send or paint',
  async (change) => {
    const v = setup()
    v.start()
    await advance(999)
    v.send.mockResolvedValue(new Response())
    if (change === 'language') v.html.lang = 'ja'
    if (change === 'tab') v.panel.hidden = true
    if (change === 'source') v.first.src = '/custom.jpg'
    if (change === 'slot') v.cards.pop()
    scroll()
    expect(vi.getTimerCount()).toBe(0)
    await advance(1001)
    expect(v.send).toHaveBeenCalledOnce()
    expect(v.first.after).not.toHaveBeenCalled()
  },
)

test.each([503, 404, 429, 500, 'network'] as const)(
  'F50-AC252 F50-AC256: Given a retry failing with %s, When no valid delay remains, Then the original stays visible',
  async (failure) => {
    const v = setup()
    const src = v.first.src
    v.start()
    await advance(0)
    if (failure === 'network') v.send.mockRejectedValueOnce(new Error())
    else
      v.send.mockResolvedValueOnce(
        new Response(null, {
          status: failure,
          headers: failure === 503 ? undefined : { 'Retry-After': '1' },
        }),
      )
    await advance(2000)
    expect(v.send).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    expect(v.first.src).toBe(src)
    expect(v.first.after).not.toHaveBeenCalled()
  },
)
