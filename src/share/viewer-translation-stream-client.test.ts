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

function open() {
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
  const result = readStream(endpoint, 'ja', pages, stop.signal, receive)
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

test('F50-AC197 F50-AC233 F50-AC228: Given a refused or broken request, When reading ends, Then unresolved pages fail without an automatic retry', async () => {
  vi.useFakeTimers()
  const receive = vi.fn()
  const run = () =>
    readStream(endpoint, 'ja', pages, new AbortController().signal, receive)
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  for (const status of [429, 403, 404, 500, 503]) {
    fetch.mockResolvedValueOnce(
      new Response(null, { status, headers: { 'Retry-After': '60' } }),
    )
    expect(await run()).toEqual({ kind: 'http', status })
  }
  fetch
    .mockResolvedValueOnce(new Response('html'))
    .mockResolvedValueOnce(new Response(null, { headers }))
  fetch.mockRejectedValueOnce(new Error('offline'))
  for (let i = 0; i < 3; i++) expect(await run()).toEqual({ kind: 'network' })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(fetch).toHaveBeenCalledTimes(8)
  expect(receive).not.toHaveBeenCalled()
  for (const name of ['done', 'error'] as const) {
    const end = open()
    end.body.enqueue(new TextEncoder().encode(encodeEvent({ event: name })))
    expect(await end.result).toEqual(
      name === 'done' ? null : { kind: 'incomplete' },
    )
  }
  const v = open()
  await v.consumed
  v.stop.abort()
  expect(await v.result).toEqual({ kind: 'aborted' })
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
