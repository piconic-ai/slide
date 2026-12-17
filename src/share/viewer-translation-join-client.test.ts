import { afterEach, expect, test, vi } from 'vitest'
import { encodeEvent, type StreamEvent } from '../translations/stream-events'
import { createTranslationSource } from './viewer-translation-source-client'

const endpoint = '/api/public/translations/owner/talk'
const sky = ['空']
const sea = ['海']
const options = { normalized: sky }
const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }

function viewer() {
  const close = new AbortController()
  const source = createTranslationSource(endpoint, 'en', {
    caps,
    signal: close.signal,
  })
  const frames = new Set<() => void>()
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.add(fn))
  vi.stubGlobal('cancelAnimationFrame', () => frames.clear())
  function paint() {
    for (const fn of [...frames]) {
      frames.delete(fn)
      fn()
    }
  }
  const replies: ((response: Response) => void)[] = []
  const fetch = vi.fn((_url: string, _init: RequestInit) => {
    const reply = Promise.withResolvers<Response>()
    replies.push(reply.resolve)
    return reply.promise
  })
  vi.stubGlobal('fetch', fetch)
  return { source, fetch, paint, replies, close }
}

function stream(...events: StreamEvent[]) {
  const body = events.map(encodeEvent).join('') + encodeEvent({ event: 'done' })
  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('F50-AC228: Given a failed shared page, When another frame mounts and the reader later returns, Then only the return permits a retry', async () => {
  const { source, fetch, paint, replies, close } = viewer()
  const first = source.page(1, sky, 'current', options)
  paint()
  replies[0](new Response(null, { status: 429 }))
  expect(await first).toBeNull()
  expect(source.answered(sky)).toBeUndefined()
  expect(source.joinPending(1, sky)).toBeUndefined()
  expect(source.visit(sea, true)).toBe(1)
  expect(source.visit(sky, false)).toBe(0)
  const other = source.page(2, sky, 'visible', { ...options, visit: 99 })
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  expect(await other).toBeNull()

  expect(source.visit(sky, true)).toBe(2)
  expect(source.visit(sky, false)).toBe(2)
  expect(source.visit(sea, false)).toBe(1)
  const retry = source.page(2, sky, 'visible', options)
  paint()
  expect(fetch).toHaveBeenCalledTimes(2)
  replies[1](stream({ event: 'page', page: 2, status: 'skipped' }))
  expect(await retry).toBeNull()
  expect(source.answered(sky)).toBeNull()
  source.reselect()
  expect(source.visit(sea, false)).toBe(3)
  expect(source.visit(sky, false)).toBe(3)
  expect(await source.page(1, sky, 'current', options)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
  close.abort()
})

test('F50-AC76 F50-AC196: Given a queued page, When the last subscriber leaves before or after dispatch, Then only dispatched work survives for another frame', async () => {
  const { source, fetch, paint, replies, close } = viewer()
  const leave = new AbortController()
  const queued = source.page(1, sky, 'near', {
    ...options,
    signal: leave.signal,
  })
  expect(source.joinPending(2, sky)).toBeUndefined()
  leave.abort()
  paint()
  expect(fetch).not.toHaveBeenCalled()
  expect(await queued).toBeNull()

  const turn = new AbortController()
  const pending = source.page(1, sky, 'current', {
    ...options,
    signal: turn.signal,
  })
  paint()
  turn.abort()
  expect(await pending).toBeNull()
  expect(source.joinPending(1, sea)).toBeUndefined()
  expect(source.joinPending(1, [' 空 '])).toBeUndefined()
  const joined = source.joinPending(2, sky)
  expect(joined).toBeDefined()
  const gone = new AbortController()
  const stale = source.joinPending(3, sky, 'visible', gone.signal)
  gone.abort()
  expect(await stale).toBeNull()
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false)
  replies[0](
    stream({
      event: 'page',
      page: 1,
      status: 'translated',
      source: 'ja',
      texts: ['Sky'],
    }),
  )
  expect(await joined).toEqual(['Sky'])
  expect(source.joinPending(1, sky)).toBeUndefined()
  expect(source.answered(sky)).toEqual(['Sky'])
  close.abort()
})

test('F50-AC99 F50-AC76: Given a title request in flight, When a frame joins its originals, Then it shares the legacy response without a stream', async () => {
  const { source, fetch, paint, replies, close } = viewer()
  const title = source.get(sky)
  const joined = source.joinPending(undefined, sky)
  const leave = new AbortController()
  const stale = source.joinPending(2, sky, 'visible', leave.signal)
  leave.abort()
  expect(await stale).toBeNull()
  expect(source.joinPending(1, sea)).toBeUndefined()
  paint()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([endpoint])
  replies[0](Response.json({ translated: true, texts: ['Sky'] }))
  expect(await joined).toEqual(['Sky'])
  expect(await title).toEqual(['Sky'])
  expect(source.joinPending(2, sky)).toBeUndefined()
  close.abort()
})
