import { afterEach, expect, onTestFinished, test, vi } from 'vitest'
import { encodeEvent, type StreamEvent } from '../translations/stream-events'
import { createTranslationChoice } from './translation-choice-client'
import type { Pending } from './viewer-translation'
import { watchViewerTranslation } from './viewer-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

vi.mock('./viewer-translation-fullscreen-client', () => ({
  observeFrameFullscreen: () => ({ fullscreen: () => false, dispose: vi.fn() }),
}))

const origin = 'https://slides.example'
const caps = { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 }
const answer = ({ id, page }: Pending) => ({
  id,
  page,
  texts: ['第' + page + '章'],
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function viewer(rejection?: 403 | 429) {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  let paint!: () => void
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => (paint = fn))
  let body!: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      body = controller
    },
  })
  const headers = { 'Content-Type': 'text/event-stream' }
  const response = new Response(rejection === 429 ? null : stream, {
    status: rejection === 429 ? 429 : 200,
    headers,
  })
  const fetch = vi.fn(async () => response)
  vi.stubGlobal('fetch', fetch)
  const post = vi.fn()
  const frame = Object.assign(new EventTarget() as HTMLIFrameElement, {
    src: origin,
    dataset: { origin },
    contentWindow: { postMessage: post },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const source = createTranslationSource('/translate', 'en', {
    caps,
    signal: new AbortController().signal,
  })
  const page = vi.fn(source.page)
  const shown = vi.fn()
  const waiting = vi.fn()
  const controls = watchViewerTranslation(frame, {
    choice: createTranslationChoice(),
    source: { ...source, page },
    stream: true,
    target: 'en',
    label: 'Translated',
    caps,
    paused: () => false,
    onShown: shown,
    onWaiting: waiting,
  })
  onTestFinished(controls.dispose)
  function report(data: object) {
    const event = new Event('message')
    const source = frame.contentWindow
    window.dispatchEvent(Object.assign(event, { data, origin, source }))
  }
  report({ type: 'slide:page', page: 1, total: 3 })
  const { id, ahead } = post.mock.lastCall![0]
  const rows = rejection === 403 ? [] : ahead.map(answer)
  report({ type: 'slide:text', ...answer({ id, page: 1 }), ahead: rows })
  paint()
  const ack = () => report({ type: 'slide:translated', id })
  function emit(event: StreamEvent) {
    body.enqueue(new TextEncoder().encode(encodeEvent(event)))
  }
  function send(page: number) {
    const texts = ['P' + page]
    emit({ event: 'page', page, status: 'translated', source: 'ja', texts })
  }
  const applied = () =>
    post.mock.calls
      .map(([m]) => m)
      .filter((m) => m.type === 'slide:translation')
  const result = (i: number) => page.mock.results[i].value
  function refuse() {
    fetch.mockResolvedValueOnce(new Response(null, { status: 403 }))
    report({ type: 'slide:text', ...answer(ahead[0]) })
    paint()
  }
  return { id, ack, send, emit, applied, fetch, shown, waiting, result, refuse }
}

test.each(['failed', 'skipped'] as const)(
  'F50-AC230 F50-AC231: Given page three arrives first, When page one translates before page two is %s, Then only page one appears and stays visible',
  async (status) => {
    const v = viewer()
    v.send(3)
    await v.result(2)
    expect(v.applied()).toEqual([])
    expect(v.waiting).toHaveBeenLastCalledWith(true)
    v.send(1)
    await v.result(0)
    expect(v.applied()).toHaveLength(1)
    v.ack()
    expect(v.shown).toHaveBeenCalledWith(true)
    v.emit({ event: 'page', page: 2, status })
    v.emit({ event: 'done' })
    await v.result(1)
    expect(v.applied()).toEqual([
      { type: 'slide:translation', id: v.id, texts: ['P1'] },
    ])
    expect(v.shown.mock.calls).toEqual([[true]])
    expect(v.waiting).toHaveBeenLastCalledWith(false)
  },
)

test('F50-AC230: Given an acknowledged translation, When a late neighbour alone gets HTTP 403, Then the notice and translation stay in place', async () => {
  const v = viewer(403)
  v.send(1)
  v.emit({ event: 'done' })
  await v.result(0)
  v.ack()
  v.refuse()
  await v.result(1)
  expect(v.fetch).toHaveBeenCalledTimes(2)
  expect(v.shown.mock.calls).toEqual([[true]])
  expect(v.applied()).toEqual([
    { type: 'slide:translation', id: v.id, texts: ['P1'] },
  ])
})

test('F50-AC233 (一部): Given a pending batch, When the whole POST gets HTTP 429, Then the original stays visible and the wait ends', async () => {
  const v = viewer(429)
  expect(v.waiting).toHaveBeenLastCalledWith(true)
  await v.result(0)
  expect(v.applied()).toEqual([])
  expect(v.shown.mock.calls).toEqual([[false]])
  expect(v.waiting).toHaveBeenLastCalledWith(false)
  expect(v.fetch).toHaveBeenCalledOnce()
})
