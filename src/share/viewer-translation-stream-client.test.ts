import { afterEach, expect, test, vi } from 'vitest'
import { encodeEvent, type StreamEvent } from '../translations/stream-events'
import { readStream } from './viewer-translation-stream-client'

const endpoint = '/api/public/translations/owner/talk'
const pages = [1, 2].map((page) => ({ page, sentences: ['Hello'] }))
const event = {
  event: 'page',
  page: 2,
  status: 'translated',
  source: 'en',
  texts: ['星'],
} as const
const headers = { 'Content-Type': 'text/event-stream; charset=utf-8' }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function open(version?: string) {
  let body!: ReadableStreamDefaultController<Uint8Array>
  const consumed = Promise.withResolvers<void>()
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        body = controller
      },
      pull() {
        consumed.resolve()
      },
    },
    { highWaterMark: 0 },
  )
  const fetch = vi.fn(async () => new Response(stream, { headers }))
  vi.stubGlobal('fetch', fetch)
  const stop = new AbortController()
  const received = Promise.withResolvers<StreamEvent>()
  const receive = vi.fn(received.resolve)
  const result = readStream(
    endpoint,
    'ja',
    pages,
    stop.signal,
    receive,
    version,
  )
  return {
    consumed: consumed.promise,
    body,
    fetch,
    stop,
    receive,
    result,
    first: received.promise,
  }
}

test('F50-AC203 F50-AC204: Given two pages, When a cached result arrives in split bytes before a disconnect, Then its reader finishes immediately and only the missing page fails', async () => {
  const v = open()
  expect(v.fetch).toHaveBeenCalledWith(
    endpoint + '/stream',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        target: 'ja',
        pages: [1, 2].map((page) => ({ page, texts: ['Hello'] })),
      }),
    }),
  )
  const bytes = new TextEncoder().encode(encodeEvent(event))
  const split = bytes.indexOf(0xe6) + 1
  v.body.enqueue(bytes.slice(0, split))
  v.body.enqueue(bytes.slice(split, -1))
  await v.consumed
  expect(v.receive).not.toHaveBeenCalled()
  v.body.enqueue(bytes.slice(-1))
  expect(await v.first).toEqual(event)
  v.body.close()
  expect(await v.result).toEqual({ kind: 'incomplete' })
  expect(v.receive).toHaveBeenCalledTimes(1)
})

test.each([429, 403, 404, 500, 503])(
  'F50-AC233: Given HTTP %i, When the stream is refused, Then the status is returned without delivering pages',
  async (status) => {
    vi.stubGlobal('fetch', async () => new Response(null, { status }))
    const receive = vi.fn()
    const result = await readStream(
      endpoint,
      'ja',
      pages,
      new AbortController().signal,
      receive,
    )
    expect(result).toEqual({ kind: 'http', status })
    expect(receive).not.toHaveBeenCalled()
  },
)

test('F50-AC228: Given a 429 with Retry-After of 60 seconds, When a minute passes, Then the request is not retried', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn(
    async () =>
      new Response(null, { status: 429, headers: { 'Retry-After': '60' } }),
  )
  vi.stubGlobal('fetch', fetch)
  const stop = new AbortController()
  const result = readStream(endpoint, 'ja', pages, stop.signal, vi.fn())
  expect(await result).toEqual({ kind: 'http', status: 429 })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetch).toHaveBeenCalledTimes(1)
})

test.each([
  ['a non-SSE response', async () => new Response('html')],
  ['an absent body', async () => new Response(null, { headers })],
  ['a connection failure', () => Promise.reject(new Error('offline'))],
] as const)(
  'F50-AC233: Given %s, When opening the stream, Then the request fails without delivering pages',
  async (_, fetch) => {
    vi.stubGlobal('fetch', fetch)
    const receive = vi.fn()
    const result = await readStream(
      endpoint,
      'ja',
      pages,
      new AbortController().signal,
      receive,
    )
    expect(result).toEqual({ kind: 'network' })
    expect(receive).not.toHaveBeenCalled()
  },
)

test.each([
  ['done', null],
  ['error', { kind: 'incomplete' }],
] as const)(
  'Given a stream ending with %s, When the terminal event arrives, Then the reader returns %j without waiting for EOF',
  async (name, expected) => {
    const v = open()
    v.body.enqueue(new TextEncoder().encode(encodeEvent({ event: name })))
    expect(await v.result).toEqual(expected)
  },
)

test('Given a stream awaiting data, When the caller aborts, Then the reader stops without delivering pages', async () => {
  const v = open()
  await v.consumed
  v.stop.abort()
  expect(await v.result).toEqual({ kind: 'aborted' })
  expect(v.receive).not.toHaveBeenCalled()
})

test('F50-AC234 F50-AC204: Given a stalled fetch or body, When thirty seconds elapse, Then reading stops and completed pages survive', async () => {
  vi.useFakeTimers()
  const v = open()
  v.body.enqueue(new TextEncoder().encode(encodeEvent(event)))
  await v.first
  const headers = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', () => headers.promise)
  const stalled = readStream(
    endpoint,
    'ja',
    pages,
    new AbortController().signal,
    vi.fn(),
  )
  const settled = vi.fn()
  void Promise.all([v.result, stalled].map((p) => p.then(settled)))
  await vi.advanceTimersByTimeAsync(29_999)
  expect(settled).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(await stalled).toEqual({ kind: 'timeout' })
  expect(await v.result).toEqual({ kind: 'timeout' })
  expect(v.receive).toHaveBeenCalledExactlyOnceWith(event)
})

test.each(['8476c257-859d-42f4-a2ba-b7f874dc746b', undefined])(
  'F50-AC288: Given deployment %s, When posting numbered pages, Then the version is included only when provided',
  async (version) => {
    const v = open(version)
    v.body.close()
    await v.result
    expect(v.fetch).toHaveBeenCalledWith(
      endpoint + '/stream',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          target: 'ja',
          ...(version ? { version } : {}),
          pages: pages.map(({ page, sentences }) => ({
            page,
            texts: sentences,
          })),
        }),
      }),
    )
  },
)
