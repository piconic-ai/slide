import { expect, onTestFinished, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { watchViewerTranslation } from '../share/viewer-translation-client'
import { createTranslationSource } from '../share/viewer-translation-source-client'
import { encodeEvent } from '../translations/stream-events'
import { watchArticleFrameTranslation } from './article-frame-translation-client'

vi.mock('../share/viewer-translation-fullscreen-client', () => ({
  observeFrameFullscreen: () => ({ fullscreen: () => false, dispose: vi.fn() }),
}))
const origin = 'https://d-public.example'
const caps = { maxSentences: 5, maxSentenceChars: 20, maxTotalChars: 100 }
const texts = (page: number) => [' 文' + page + ' ']

function embed(page: number) {
  const postMessage = vi.fn()
  const source = { postMessage }
  const frame = Object.assign(new EventTarget() as HTMLIFrameElement, {
    contentWindow: source,
    src: origin + '/#' + page,
    dataset: { origin },
    isConnected: true,
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const box = {
    dataset: { articleFrame: origin, articleFramePage: String(page) },
    querySelector: () => frame,
    getBoundingClientRect: () => ({ top: page * 40, bottom: page * 40 + 20 }),
  }
  function send(data: object) {
    const event = Object.assign(new Event('message'), { source, origin, data })
    window.dispatchEvent(event)
  }
  function extract(marked = true) {
    send({ type: 'slide:page', page, total: 3 })
    const { id, ahead, originalFirst } = postMessage.mock.lastCall![0]
    expect(originalFirst).toBe(marked || undefined)
    if (page !== 1) expect(ahead).toBeUndefined()
    const rows = ahead?.map(({ page, id }: { page: number; id: string }) => ({
      page,
      id,
      texts: texts(page),
    }))
    send({ type: 'slide:text', id, page, texts: texts(page), ahead: rows })
    return () => send({ type: 'slide:translated', id })
  }
  const applied = () =>
    postMessage.mock.calls
      .filter(([m]) => m.type === 'slide:translation')
      .map(([m]) => m.texts)
  return { box, frame, extract, applied }
}

function setup(enabled = true) {
  vi.useFakeTimers()
  const win = Object.assign(new EventTarget(), { innerHeight: 100 })
  vi.stubGlobal('window', win)
  let sync = () => {}
  class Observer {
    constructor(callback: () => void) {
      sync = callback
    }
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const paint = vi.fn<() => void>()
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    paint.mockImplementationOnce(fn)
    return 1
  })
  let body!: ReadableStreamDefaultController<Uint8Array>
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => {
    if (!enabled) return Response.json({ translated: true, texts: ['Old'] })
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        body = c
      },
    })
    const headers = { 'Content-Type': 'text/event-stream' }
    return new Response(stream, { headers })
  })
  vi.stubGlobal('fetch', fetch)
  const main = embed(1)
  const two = embed(2)
  const three = embed(3)
  const boxes = [two.box, three.box]
  const viewer = Object.assign(new EventTarget() as Element, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    querySelector: () => main.frame,
    querySelectorAll: () => boxes,
    contains: (box: typeof two.box) => boxes.includes(box),
  })
  const choice = createTranslationChoice()
  const controller = new AbortController()
  const stream = enabled
    ? { caps, signal: controller.signal, waitForMain: true }
    : undefined
  const source = createTranslationSource('/api', 'en', stream)
  const page = vi.fn(source.page)
  const options = { choice, caps, source, target: 'en' } as const
  const notice = vi.fn()
  const stop = watchArticleFrameTranslation(viewer, {
    ...options,
    stream: enabled ? { ...source, page } : undefined,
    onNotice: notice,
  })
  const controls =
    enabled &&
    watchViewerTranslation(main.frame, {
      ...options,
      stream: true,
      paused: () => false,
      label: 'EN',
      onShown: vi.fn(),
    })
  onTestFinished(() => {
    stop()
    if (controls) controls.dispose()
    controller.abort()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  async function emit(page: number) {
    const event = encodeEvent({
      event: 'page',
      page,
      source: 'ja',
      status: 'translated',
      texts: ['P' + page],
    })
    body.enqueue(new TextEncoder().encode(event))
    await vi.advanceTimersByTimeAsync(0)
  }
  const frames = { main, two, three, boxes, sync }
  return { ...frames, fetch, page, notice, emit, paint, stop, choice }
}

test.each(['before', 'after'])(
  'F50-AC206: Given article frames ready %s the main POST, When page three arrives first, Then one request serves both frames and each applies its own result once',
  async (order) => {
    const v = setup()
    if (order === 'after') {
      v.main.extract()
      v.paint()
    }
    const ack = v.two.extract()
    v.three.extract()
    if (order === 'before') {
      v.paint()
      expect(v.fetch).not.toHaveBeenCalled()
      v.main.extract()
    }
    v.paint()
    const pages = JSON.parse(String(v.fetch.mock.calls[0][1].body)).pages
    expect(pages).toEqual(
      [1, 2, 3].map((page) => ({ page, texts: ['文' + page] })),
    )
    expect(v.page.mock.calls.map((c) => c[2])).toEqual(['visible', 'near'])
    await vi.advanceTimersByTimeAsync(15_001)
    await v.emit(3)
    expect(v.three.applied()).toEqual([['P3']])
    expect(v.two.applied()).toEqual([])
    await v.emit(2)
    expect(v.two.applied()).toEqual([['P2']])
    expect(v.notice).not.toHaveBeenCalledWith('shown')
    ack()
    expect(v.notice).toHaveBeenLastCalledWith('shown')
    expect(v.fetch).toHaveBeenCalledOnce()
  },
)

test.each(['load', 'remove', 'original', 'dispose'])(
  'F50-AC196 F50-AC213: Given an article subscription, When %s invalidates it, Then the initial collection sends no stale work',
  (action) => {
    const v = setup()
    v.two.extract()
    const signal = v.page.mock.calls[0][3].signal!
    if (action === 'load') v.two.frame.dispatchEvent(new Event('load'))
    if (action === 'remove') {
      v.boxes.shift()
      v.sync()
    }
    if (action === 'original') v.choice.dispatch({ kind: 'original' })
    if (action === 'dispose') v.stop()
    expect(signal.aborted).toBe(true)
    vi.advanceTimersByTime(30_000)
    v.paint()
    expect(v.fetch).not.toHaveBeenCalled()
  },
)

test('F50-AC206: Given a silent main deck, When collection expires, Then the article gets a full connection deadline', async () => {
  const v = setup()
  v.two.extract()
  const signal = v.page.mock.calls[0][3].signal!
  vi.advanceTimersByTime(30_000)
  v.paint()
  expect(v.fetch).toHaveBeenCalledOnce()
  expect(signal.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(signal.aborted).toBe(true)
  expect(v.two.applied()).toEqual([])
})

test('F50-AC206: Given no stream flag, When an article asks, Then it uses the legacy endpoint', async () => {
  const v = setup(false)
  v.two.extract(false)
  await vi.advanceTimersByTimeAsync(0)
  expect(v.fetch.mock.calls[0][0]).toBe('/api')
  expect(v.two.applied()).toEqual([['Old']])
})
