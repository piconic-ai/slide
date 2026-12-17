import { afterEach, expect, test, vi } from 'vitest'
import { encodeEvent } from '../translations/stream-events'
import { createTranslationSource } from './viewer-translation-source-client'

const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }
const sky = ['空']
const sea = ['海']

function fail(): never {
  throw new Error('Subscriber failed')
}

function viewer() {
  const source = createTranslationSource('/translate', 'en', {
    caps,
    signal: new AbortController().signal,
  })
  const frames: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn))
  function paint() {
    for (const fn of frames.splice(0)) fn()
  }
  const gate = Promise.withResolvers<Response>()
  const fetch = vi.fn((_url: string, _init: RequestInit) => gate.promise)
  vi.stubGlobal('fetch', fetch)
  return { source, paint, gate, fetch }
}

function translated(page: number, text: string) {
  const result = encodeEvent({
    event: 'page',
    page,
    status: 'translated',
    source: 'ja',
    texts: [text],
  })
  return new Response(result + encodeEvent({ event: 'done' }), {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('Given two subscribers for one sequence, When one check throws at paint, Then the other subscriber and the following batch receive translations', async () => {
  const { source, paint, gate, fetch } = viewer()
  const stale = source.page(1, sky, 'current', {
    normalized: sky,
    beforeSend: fail,
  })
  const live = source.page(2, sky, 'visible', { normalized: sky })
  paint()
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).pages).toEqual([
    { page: 2, texts: sky },
  ])
  const next = source.page(3, sea, 'near', { normalized: sea })
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  fetch.mockResolvedValueOnce(translated(3, 'Sea'))
  gate.resolve(translated(2, 'Sky'))
  expect(await Promise.all([stale, live, next])).toEqual([
    null,
    ['Sky'],
    ['Sea'],
  ])
  expect(fetch).toHaveBeenCalledTimes(2)
})

test.each(['throws', 'returns false'])(
  'Given a pending batch and two queued subscribers, When a check %s on 404, Then the pending batch settles and only the valid subscriber uses the legacy endpoint',
  async (action) => {
    const { source, paint, gate, fetch } = viewer()
    const pending = source.page(1, sky, 'current', { normalized: sky })
    paint()
    let valid = true
    const rejected = source.page(2, sea, 'near', {
      normalized: sea,
      beforeSend: () => valid || (action === 'throws' ? fail() : false),
    })
    const accepted = source.page(3, sea, 'visible', {
      normalized: sea,
      beforeSend: () => true,
    })
    paint()
    valid = false
    fetch.mockResolvedValueOnce(
      Response.json({ translated: true, texts: ['Sea'] }),
    )
    gate.resolve(new Response(null, { status: 404 }))
    expect(await Promise.all([pending, rejected, accepted])).toEqual([
      null,
      null,
      ['Sea'],
    ])
    expect(source.joinPending(1, sky)).toBeUndefined()
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/translate/stream',
      '/translate',
    ])
  },
)

test('Given a busy stream, When a check queues another subscription, Then the new check waits for the next paint', async () => {
  const { source, paint, gate, fetch } = viewer()
  const pending = source.page(1, sky, 'current', { normalized: sky })
  paint()
  const check = vi.fn(() => false)
  const queued = source.page(2, sea, 'near', {
    normalized: sea,
    beforeSend() {
      void source.page(3, sea, 'near', { normalized: sea, beforeSend: check })
      return false
    },
  })
  paint()
  expect(check).not.toHaveBeenCalled()
  paint()
  expect(check).toHaveBeenCalledOnce()
  gate.resolve(translated(1, 'Sky'))
  expect(await Promise.all([pending, queued])).toEqual([['Sky'], null])
  expect(fetch).toHaveBeenCalledOnce()
})

test('Given a throwing pending listener, When a batch starts, Then the next listener can join and both subscribers receive the answer', async () => {
  const { source, paint, gate, fetch } = viewer()
  source.onPending!(fail)
  const join = vi.fn(() => source.joinPending(2, sky))
  source.onPending!(join)
  const first = source.page(1, sky, 'current', { normalized: sky })
  paint()
  expect(join).toHaveBeenCalledOnce()
  gate.resolve(translated(1, 'Sky'))
  expect(await first).toEqual(['Sky'])
  expect(await join.mock.results[0].value).toEqual(['Sky'])
  expect(fetch).toHaveBeenCalledOnce()
})
