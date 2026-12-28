import { afterEach, expect, test, vi } from 'vitest'
import { encodeEvent, type StreamEvent } from '../translations/stream-events'
import { createTranslationSource } from './viewer-translation-source-client'

const endpoint = '/api/public/translations/owner/talk'
const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }
const title = ['空']
const sky = { normalized: title }
const sea = { normalized: ['海'] }
const mountain = { normalized: ['山'] }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function viewer(enabled = true, limits = caps) {
  const close = new AbortController()
  const stream = enabled ? { caps: limits, signal: close.signal } : undefined
  const source = createTranslationSource(endpoint, 'en', stream)
  const frames = new Set<() => void>()
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    frames.add(fn)
    return fn
  })
  vi.stubGlobal('cancelAnimationFrame', (fn: () => void) => frames.delete(fn))
  function paint() {
    for (const fn of [...frames]) {
      frames.delete(fn)
      fn()
    }
  }

  const bodies: ReadableStreamDefaultController<Uint8Array>[] = []
  const third = Promise.withResolvers<void>()
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (url === endpoint)
      return Response.json({ translated: true, texts: ['Sky'] })
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        bodies.push(controller)
      },
    })
    if (bodies.length === 3) third.resolve()
    return new Response(body, {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  })
  vi.stubGlobal('fetch', fetch)
  function emit(index: number, event: StreamEvent) {
    bodies[index].enqueue(new TextEncoder().encode(encodeEvent(event)))
  }
  function send(index: number, page: number, text = 'Sky') {
    emit(index, {
      event: 'page',
      page,
      status: 'translated',
      source: 'ja',
      texts: [text],
    })
  }
  return { source, paint, fetch, send, emit, close, third: third.promise }
}

test('Given a viewer with no-referrer, When the page stream posts, Then it leaves the request mode unset to preserve the page origin', async () => {
  const { source, paint, fetch, send, emit, close } = viewer()
  try {
    const current = source.page(1, title, 'current', sky)
    paint()
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(endpoint + '/stream')
    expect(init.method).toBe('POST')
    expect(init).not.toHaveProperty('mode')
    expect(JSON.parse(String(init.body))).toEqual({
      target: 'en',
      pages: [{ page: 1, texts: ['空'] }],
    })
    send(0, 1)
    emit(0, { event: 'done' })
    expect(await current).toEqual(['Sky'])
  } finally {
    close.abort()
  }
})

test('Given current and nearby texts, When the next frame runs, Then one ordered POST contains only live subscriptions', async () => {
  const { source, paint, fetch, send, close } = viewer()
  const leave = new AbortController()
  const gone = source.page(1, ['山'], 'near', {
    ...mountain,
    signal: leave.signal,
  })
  const near = source.page(3, ['海'], 'near', sea)
  const current = source.page(2, [' 空 '], 'current', sky)
  leave.abort()
  expect(await gone).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  const [url, init] = fetch.mock.calls[0]
  expect(url).toBe(endpoint + '/stream')
  expect(JSON.parse(String(init.body)).pages).toEqual([
    { page: 2, texts: title },
    { page: 3, texts: ['海'] },
  ])
  send(0, 3, 'Sea')
  expect(await near).toEqual(['Sea'])
  expect(source.answered([' 空 '])).toBeUndefined()
  send(0, 2)
  expect(await current).toEqual(['Sky'])
  close.abort()
})

test('F50-AC196: Given two active streams, When the current page changes, Then a third waits for an idle stream to close and disposal stops the rest', async () => {
  const { source, paint, fetch, send, close, third } = viewer()
  const leave = new AbortController()
  const old = source.page(1, ['山'], 'current', {
    ...mountain,
    signal: leave.signal,
  })
  paint()
  const second = source.page(2, ['海'], 'current', sea)
  paint()
  const current = source.page(3, title, 'current', sky)
  paint()
  expect(fetch).toHaveBeenCalledTimes(2)
  leave.abort()
  paint()
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)
  await third
  send(2, 3)
  expect(await current).toEqual(['Sky'])
  expect(await old).toBeNull()
  close.abort()
  expect(await second).toBeNull()
  expect(fetch.mock.calls.every(([, init]) => init.signal?.aborted)).toBe(true)
})

test('F50-AC228 F50-AC234: Given a timed out page, When requested again, Then only a new visit starts another stream', async () => {
  vi.useFakeTimers()
  const { source, paint, fetch, send, close } = viewer()
  const first = source.page(1, title, 'current', sky)
  paint()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(await first).toBeNull()
  expect(await source.page(1, title, 'current', sky)).toBeNull()
  expect(await source.get(title)).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
  const again = source.page(1, title, 'current', {
    ...sky,
    visit: 1,
  })
  paint()
  send(1, 1)
  expect(await again).toEqual(['Sky'])
  close.abort()
})

test.each([true, false])(
  'F50-AC99: Given streaming is %s, When the title is requested before the page, Then both share one legacy POST',
  async (enabled) => {
    const { source, fetch, close } = viewer(enabled)
    const first = source.get(title)
    expect(await source.page(1, title, 'current', sky)).toEqual(['Sky'])
    expect(await first).toEqual(['Sky'])
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([endpoint])
    close.abort()
  },
)

test('F50-AC99: Given a queued page, When its title joins before and after sending, Then both use the same stream and a renamed title uses the legacy endpoint', async () => {
  const { source, paint, fetch, send, close } = viewer()
  const page = source.page(1, title, 'current', sky)
  const queued = source.get(title)
  paint()
  const pending = source.get(title)
  send(0, 1)
  for (const answer of [page, queued, pending])
    expect(await answer).toEqual(['Sky'])
  expect(await source.get(title)).toEqual(['Sky'])
  await source.get(['青空'])
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    endpoint + '/stream',
    endpoint,
  ])
  close.abort()
})

test('F50-AC99 F50-AC228: Given a failed title request, When the same page is requested again, Then it waits for a new visit before using the stream', async () => {
  const { source, paint, fetch, send, close } = viewer()
  fetch.mockRejectedValueOnce(new Error('offline'))
  const first = source.get(title)
  expect(await source.page(1, title, 'current', sky)).toBeNull()
  expect(await first).toBeNull()
  expect(await source.page(1, title, 'current', sky)).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
  const next = source.page(1, title, 'current', {
    ...sky,
    visit: 1,
  })
  paint()
  send(0, 1)
  expect(await next).toEqual(['Sky'])
  expect(await source.get(title)).toEqual(['Sky'])
  close.abort()
})

test('F50-AC228 F50-AC233: Given one occupied connection and two current chunks, When the first chunk returns 404, Then only the unsent page and its title share one legacy POST', async () => {
  const { source, paint, fetch, send, close } = viewer(true, {
    ...caps,
    maxSentences: 1,
  })
  const active = source.page(1, ['山'], 'current', mountain)
  paint()
  fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
  const missing = source.page(2, ['海'], 'current', sea)
  const queued = source.page(3, [' 空 '], 'current', sky)
  const joined = source.get([' 空 '])
  paint()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(await missing).toBeNull()
  expect(await source.page(2, ['海'], 'current', sea)).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    endpoint + '/stream',
    endpoint + '/stream',
    endpoint,
  ])
  expect(JSON.parse(String(fetch.mock.calls[2][1].body))).toEqual({
    target: 'en',
    texts: [' 空 '],
  })
  expect(await queued).toEqual(['Sky'])
  expect(await joined).toEqual(['Sky'])
  send(0, 1, 'Mountain')
  expect(await active).toEqual(['Mountain'])
  expect(fetch).toHaveBeenCalledTimes(3)
  close.abort()
})

test('Given three current chunks, When one frame runs, Then two POSTs start and the third waits for a connection to close', async () => {
  const { source, paint, fetch, send, emit, close, third } = viewer(true, {
    ...caps,
    maxSentences: 1,
  })
  const first = source.page(1, title, 'current', sky)
  const second = source.page(2, ['海'], 'current', sea)
  const last = source.page(3, ['山'], 'current', mountain)
  paint()
  expect(fetch).toHaveBeenCalledTimes(2)
  send(1, 2, 'Sea')
  expect(await second).toEqual(['Sea'])
  expect(fetch).toHaveBeenCalledTimes(2)
  emit(1, { event: 'done' })
  await third
  expect(fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
    [endpoint + '/stream', 'POST'],
    [endpoint + '/stream', 'POST'],
    [endpoint + '/stream', 'POST'],
  ])
  send(2, 3, 'Mountain')
  expect(await last).toEqual(['Mountain'])
  send(0, 1)
  expect(await first).toEqual(['Sky'])
  close.abort()
})

test('F50-AC228 F50-AC233: Given two streams, When one returns 404, Then only new requests use the old endpoint and neither batch is replayed', async () => {
  const { source, paint, fetch, send, close } = viewer()
  const first = source.page(1, title, 'current', sky)
  paint()
  fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
  const missing = source.page(2, ['海'], 'current', sea)
  paint()
  expect(await missing).toBeNull()
  expect(await source.get(['海'])).toBeNull()
  const joined = source.get(title)
  await source.page(3, ['山'], 'current', mountain)
  send(0, 1)
  expect(await first).toEqual(['Sky'])
  expect(await joined).toEqual(['Sky'])
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    endpoint + '/stream',
    endpoint + '/stream',
    endpoint,
  ])
  close.abort()
})

test('F50-AC99: Given a failed title request, When get is called again, Then the legacy endpoint is retried once and the saved answer is reused', async () => {
  const { source, paint, fetch, close } = viewer()
  fetch.mockRejectedValueOnce(new Error('offline'))
  expect(await source.get(title)).toBeNull()
  expect(source.answered(title)).toBeUndefined()
  expect(await source.page(1, title, 'current', sky)).toBeNull()
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  expect(await source.get(title)).toEqual(['Sky'])
  expect(source.answered(title)).toEqual(['Sky'])
  expect(await source.get(title)).toEqual(['Sky'])
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([endpoint, endpoint])
  close.abort()
})

test('F50-AC197: Given skipped, failed, wrong-count and wrong-language results, When a valid page arrives in the same batch, Then its translation is available and only the skipped page caches a null answer', async () => {
  const { source, paint, fetch, emit, send, close } = viewer()
  const texts = [title, ['海'], ['山'], ['月'], ['星']]
  const results = texts.map((originals, index) =>
    source.page(index + 1, originals, index === 0 ? 'current' : 'near', {
      normalized: originals,
    }),
  )
  expect(source.answered(title)).toBeUndefined()
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).pages).toHaveLength(5)
  expect(source.answered(title)).toBeUndefined()
  emit(0, { event: 'page', page: 2, status: 'skipped' })
  emit(0, { event: 'page', page: 3, status: 'failed' })
  emit(0, {
    event: 'page',
    page: 4,
    status: 'translated',
    source: 'ja',
    texts: ['Moon', 'Extra'],
  })
  emit(0, {
    event: 'page',
    page: 5,
    status: 'translated',
    source: 'en',
    texts: ['Star'],
  })
  send(0, 1)
  expect(await Promise.all(results)).toEqual([['Sky'], null, null, null, null])
  expect(texts.map((originals) => source.answered(originals))).toEqual([
    ['Sky'],
    null,
    undefined,
    undefined,
    undefined,
  ])
  close.abort()
})

test.each([403, 429, 'offline'] as const)(
  'F50-AC233: Given a request that fails (%s), When another page is requested, Then the first page has no answer and the new page still uses the stream',
  async (failure) => {
    const { source, paint, fetch, send, close } = viewer()
    if (failure === 'offline') fetch.mockRejectedValueOnce(new Error('offline'))
    else fetch.mockResolvedValueOnce(new Response(null, { status: failure }))
    const first = source.page(1, ['海'], 'current', sea)
    paint()
    expect(await first).toBeNull()
    expect(source.answered(['海'])).toBeUndefined()
    const next = source.page(2, title, 'current', sky)
    paint()
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      endpoint + '/stream',
      endpoint + '/stream',
    ])
    send(0, 2)
    expect(await next).toEqual(['Sky'])
    close.abort()
  },
)
