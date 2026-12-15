import { afterEach, expect, test, vi } from 'vitest'
import { watchReadingTranslation } from './reading-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const origin = 'https://deck.example'
const texts = ['こんにちは']
const translated = ['Hello']

class Box {
  frame: Frame | null = null
  get firstElementChild() {
    return this.frame
  }
  querySelector(selector: string) {
    return selector === ':scope > iframe.reading-frame' ? this.frame : null
  }
}

class Frame {
  contentWindow = { postMessage: vi.fn() }
  src: string
  constructor(
    readonly parentElement: Box,
    readonly page: number,
  ) {
    this.src = origin + '/#' + page
    parentElement.frame = this
  }
  report(data: unknown, from = origin) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        source: this.contentWindow,
        origin: from,
        data,
      }),
    )
  }
  messages(type: string) {
    return this.contentWindow.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === type)
  }
  ask() {
    this.report({ type: 'slide:page', page: this.page })
    const [request] = this.messages('slide:text-request')
    expect(request).toEqual({
      type: 'slide:text-request',
      id: expect.any(String),
    })
    return request.id as string
  }
  answer(sentences = texts, id = this.ask()) {
    this.report({ type: 'slide:text', page: this.page, id, texts: sentences })
    return id
  }
}

function setup() {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  let sequence = 0
  vi.stubGlobal('crypto', { randomUUID: () => 'id-' + ++sequence })
  const disconnect = vi.fn()
  let sync = () => {}
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        sync = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const boxes = Array.from({ length: 10 }, () => new Box())
  const first = new Frame(boxes[0], 1)
  const second = new Frame(boxes[1], 2)
  const column = {
    querySelectorAll: (selector: string) =>
      selector === ':scope > .reading-page' ? boxes : [],
    contains: (frame: Frame) => boxes.some((box) => box.frame === frame),
  }
  const reply = Promise.withResolvers<unknown>()
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => ({
    ok: true,
    json: () => reply.promise,
  }))
  vi.stubGlobal('fetch', fetch)
  const source = createTranslationSource('/api/translation', 'en')
  const controls = watchReadingTranslation(column as unknown as HTMLElement, {
    source,
    target: 'en',
    caps: { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 },
    now: () => Date.now(),
    schedule: (callback, delay) => Number(setTimeout(callback, delay)),
    cancel: (timer) => clearTimeout(timer),
  })
  const update = (top = 1) =>
    controls.update({
      count: 10,
      scrollTop: (top - 1) * 100,
      viewportHeight: 100,
      stride: 100,
      range: { first: Math.max(1, top - 2), last: Math.min(10, top + 3) },
    })
  update()
  async function finish(
    body: unknown = { translated: true, texts: translated },
  ) {
    reply.resolve(body)
    await vi.advanceTimersByTimeAsync(0)
  }
  return {
    first,
    second,
    boxes,
    fetch,
    source,
    finish,
    sync,
    disconnect,
    ...controls,
    update,
  }
}

test('F50-AC73 F50-AC92: Given loaded and newly mounted frames, When the column changes, Then only page boxes are asked for their own page at their origin', () => {
  const { first, boxes, sync } = setup()
  const last = new Frame(boxes[9], 10)
  const outside = new Frame(new Box(), 1)
  sync()
  for (const frame of [first, last]) {
    expect(frame.contentWindow.postMessage.mock.calls).toEqual([
      [{ type: 'slide:page-request' }, origin],
    ])
    frame.ask()
    frame.ask()
    expect(frame.messages('slide:text-request')).toHaveLength(1)
  }
  outside.report({ type: 'slide:page', page: 1 })
  expect(outside.contentWindow.postMessage).not.toHaveBeenCalled()
})

test('F50-AC92: Given missing, mismatched or foreign page reports, When the view settles, Then no text or translation is requested', () => {
  const { first, fetch } = setup()
  first.report({ type: 'slide:page' })
  first.report({ type: 'slide:page', page: 2 })
  first.report({ type: 'slide:page', page: 1 }, 'https://elsewhere.example')
  vi.advanceTimersByTime(600)
  expect(first.messages('slide:text-request')).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
})

test('F50-AC73 F50-AC74: Given a text request, When the source, id or page is wrong, Then only the matching reply is sent', () => {
  const { first, second, fetch } = setup()
  const id = first.ask()
  second.ask()
  const data = { type: 'slide:text', id, page: 1, texts }
  second.report(data)
  first.report({ ...data, id: 'other' })
  first.report({ ...data, page: 2 })
  first.report(data, 'https://elsewhere.example')
  vi.advanceTimersByTime(600)
  expect(fetch).not.toHaveBeenCalled()
  first.report(data)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(first.messages('slide:translation-release')).toEqual([])
})

test('F50-AC73 F50-AC76: Given two frames with equal text, When the edges stay still for 600ms, Then one POST supplies both requests with their own ids', async () => {
  const { first, second, fetch, finish } = setup()
  const ids = [first.answer(), second.answer()]
  expect(ids[0]).not.toBe(ids[1])
  vi.advanceTimersByTime(599)
  expect(fetch).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [, init] = fetch.mock.calls[0]
  expect(init.method).toBe('POST')
  expect(JSON.parse(String(init.body))).toEqual({ target: 'en', texts })
  await finish()
  for (const [i, frame] of [first, second].entries()) {
    const id = ids[i]
    expect(frame.contentWindow.postMessage).toHaveBeenCalledWith(
      { type: 'slide:translation', id, texts: translated },
      origin,
    )
    frame.report({ type: 'slide:translated', id })
    frame.report({ type: 'slide:page', page: frame.page })
    expect(frame.messages('slide:text-request')).toHaveLength(1)
  }
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('F50-AC76: Given a translation already answered by the viewer, When a frame supplies the same text, Then the answer is delivered immediately without another POST', async () => {
  const { source, first, fetch, finish } = setup()
  const ahead = source.get(texts, true)
  await finish()
  await ahead
  const id = first.answer()
  expect(first.messages('slide:translation')).toEqual([
    { type: 'slide:translation', id, texts: translated },
  ])
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('F50-AC83: Given a retained frame, When it leaves and returns before sending, Then it waits for a new stable interval', () => {
  const { first, update, fetch } = setup()
  first.answer()
  vi.advanceTimersByTime(599)
  update(8)
  vi.advanceTimersByTime(600)
  expect(fetch).not.toHaveBeenCalled()
  update()
  vi.advanceTimersByTime(599)
  expect(fetch).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(fetch).toHaveBeenCalledTimes(1)
})

const long = 'あ'.repeat(2000)
const full = Array(5).fill(long)
test.each([
  ['empty', []],
  ['same language', ['Hello']],
  ['201 sentences', Array(201).fill('あ')],
  ['2001 characters', [long + 'あ']],
  ['10001 total characters', [...full, 'あ']],
] as [string, string[]][])(
  'F50-AC81: Given %s When the frame replies Then the original is released without a POST',
  (_, input) => {
    const { first, fetch } = setup()
    first.answer(input)
    expect(first.messages('slide:translation-release')).toHaveLength(1)
    vi.advanceTimersByTime(600)
    expect(fetch).not.toHaveBeenCalled()
  },
)

test('F50-AC81: Given sentences exactly at the limits, When both pages qualify, Then both requests start without awaiting either answer', () => {
  const { first, second, fetch } = setup()
  first.answer(Array(200).fill('あ'))
  second.answer(full)
  vi.advanceTimersByTime(600)
  expect(fetch).toHaveBeenCalledTimes(2)
})

test.each([{ translated: false }, { translated: true, texts: [] }])(
  'F50-AC81: Given a service reply of %j When no usable answer arrives Then the original is released',
  async (body) => {
    const { first, finish } = setup()
    first.answer()
    vi.advanceTimersByTime(600)
    await finish(body)
    expect(first.messages('slide:translation-release')).toHaveLength(1)
    expect(first.messages('slide:translation')).toEqual([])
  },
)

test.each(['removed', 'src', 'window', 'page', 'stop', 'dispose'] as const)(
  'F50-AC75 F50-AC84: Given a pending answer invalidated by %s When it arrives Then the shared result survives without reaching a stale frame',
  async (reason) => {
    const v = setup()
    const frame = v.first
    const child = frame.contentWindow
    frame.answer()
    vi.advanceTimersByTime(600)
    expect(v.fetch).toHaveBeenCalledTimes(1)
    switch (reason) {
      case 'removed':
        frame.parentElement.frame = null
        v.sync()
        new Frame(frame.parentElement, 1)
        v.sync()
        break
      case 'src':
        frame.src = origin + '/other/#1'
        break
      case 'window':
        frame.contentWindow = { postMessage: vi.fn() }
        break
      case 'page':
        frame.report({ type: 'slide:page', page: 2 })
        break
      case 'stop':
        v.stop()
        break
      case 'dispose':
        v.dispose()
        break
    }
    await v.finish()
    expect(v.source.answered(texts)).toEqual(translated)
    expect(child.postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'slide:translation' }),
      origin,
    )
    expect(frame.parentElement.frame?.messages('slide:translation')).toEqual([])
  },
)

test('F50-AC84: Given a queued frame and a retained frame When stopped Then both get the original and no work resumes', () => {
  const v = setup()
  const retained = new Frame(v.boxes[9], 10)
  v.sync()
  v.first.answer()
  v.stop()
  v.dispose()
  v.update()
  vi.advanceTimersByTime(600)
  expect(v.disconnect).toHaveBeenCalledTimes(1)
  expect(v.fetch).not.toHaveBeenCalled()
  for (const frame of [v.first, v.second, retained])
    expect(frame.messages('slide:original')).toHaveLength(1)
})
