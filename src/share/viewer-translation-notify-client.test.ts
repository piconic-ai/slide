import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationSource } from './viewer-translation-source-client'

const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }
const sky = ['空']
const sea = ['海']

function viewer(enabled = true) {
  const close = new AbortController()
  const stream = enabled ? { caps, signal: close.signal } : undefined
  const source = createTranslationSource('/translate', 'en', stream)
  const gate = Promise.withResolvers<Response>()
  const fetch = vi.fn((_url: string, _init: RequestInit) => gate.promise)
  vi.stubGlobal('fetch', fetch)
  const frames: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn))
  function paint() {
    for (const fn of frames.splice(0)) fn()
  }
  return { source, gate, fetch, paint, close }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('F50-AC232 F50-AC76: Given two subscribers and a waiting frame, When one check fails at paint, Then only the other sends and the waiting frame joins once', async () => {
  const { source, gate, fetch, paint } = viewer()
  const join = vi.fn((_key: string) => source.joinPending(3, sky))
  const off = source.onPending!(join)
  const beforeSend = vi.fn(() => true)
  const invalid = { normalized: sky, beforeSend: () => false }
  const stale = source.page(1, sky, 'current', invalid)
  const live = source.page(2, sky, 'visible', { normalized: sky, beforeSend })
  expect(join).not.toHaveBeenCalled()
  paint()
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).pages).toEqual([
    { page: 2, texts: sky },
  ])
  expect(await stale).toBeNull()
  expect(beforeSend).toHaveBeenCalledOnce()
  expect(join).toHaveBeenCalledExactlyOnceWith(JSON.stringify(sky))
  expect(join.mock.results[0].value).toBeDefined()
  expect(fetch).toHaveBeenCalledOnce()
  off()
  gate.resolve(new Response(null, { status: 429 }))
  await live
  const next = source.page(4, sea, 'visible', { normalized: sea })
  paint()
  await next
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(join).toHaveBeenCalledOnce()
})

test.each([429, 404])(
  'F50-AC232: Given queued work behind a request, When it finishes with %i after scrolling, Then stale work reaches neither endpoint',
  async (status) => {
    const { source, gate, fetch, paint } = viewer()
    const first = source.page(1, sky, 'current', { normalized: sky })
    paint()
    let valid = true
    const queued = source.page(2, sea, 'near', {
      normalized: sea,
      beforeSend: () => valid,
    })
    paint()
    expect(fetch).toHaveBeenCalledOnce()
    valid = false
    gate.resolve(new Response(null, { status }))
    await Promise.all([first, queued])
    expect(fetch).toHaveBeenCalledOnce()
  },
)

test('Given a viewer closing during dispatch, When another listener is waiting, Then notifications stop immediately', () => {
  const { source, paint, close } = viewer()
  source.onPending!(() => close.abort())
  const notify = vi.fn()
  source.onPending!(notify)
  void source.page(1, sky, 'visible', { normalized: sky })
  paint()
  expect(close.signal.aborted).toBe(true)
  expect(notify).not.toHaveBeenCalled()
})

test('Given streaming is disabled, When a page is requested, Then neither notification nor a queue check runs', async () => {
  const { source, gate, fetch } = viewer(false)
  const beforeSend = vi.fn(() => false)
  expect(source.onPending).toBeUndefined()
  const page = source.page(1, sky, 'visible', { normalized: sky, beforeSend })
  gate.resolve(Response.json({ translated: true, texts: ['Sky'] }))
  expect(await page).toEqual(['Sky'])
  expect(fetch).toHaveBeenCalledOnce()
  expect(beforeSend).not.toHaveBeenCalled()
})
