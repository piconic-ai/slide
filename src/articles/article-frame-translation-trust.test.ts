import { afterEach, expect, test, vi } from 'vitest'
import type { TranslationChoice } from '../share/translation-choice'
import { watchArticleFrameTranslation } from './article-frame-translation-client'

const origin = 'https://d-public.example'
const other = 'https://d-other.example'
const page = { type: 'slide:page', page: 1 }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function embed() {
  const postMessage = vi.fn()
  const contentWindow = { postMessage }
  const frame = Object.assign(new EventTarget(), {
    isConnected: true,
    src: origin + '/#1',
    contentWindow,
  })
  const dataset = { articleFrame: origin, articleFramePage: '1' }
  const box = { dataset, querySelector: () => frame }

  function send(data: unknown, from = origin) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        source: contentWindow,
        origin: from,
        data,
      }),
    )
  }

  function text() {
    send(page)
    const [request, destination] = postMessage.mock.calls.at(-1)!
    expect(destination).toBe(origin)
    expect(request).toEqual({
      type: 'slide:text-request',
      id: expect.any(String),
    })
    return { type: 'slide:text', id: request.id, page: 1, texts: ['日本語'] }
  }

  return { frame, box, postMessage, send, text }
}

function setup(...items: ReturnType<typeof embed>[]) {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  let sync = () => {}
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        sync = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  const deck = { src: origin + '/' }
  const boxes = items.map((item) => item.box)
  const viewer = Object.assign(new EventTarget() as Element, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    querySelector: () => deck,
    querySelectorAll: () => boxes,
    contains: (box: (typeof boxes)[number]) => boxes.includes(box),
  })
  let select: (value: TranslationChoice) => void = () => {}
  const source = {
    answered: vi.fn(() => ['English']),
    get: vi.fn(async () => ['English']),
  }
  const stop = watchArticleFrameTranslation(viewer, {
    source,
    choice: {
      read: () => ({ kind: 'auto-unseen' }),
      subscribe(listener) {
        select = listener
        return () => {}
      },
    },
    caps: { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 },
    target: 'en',
  })
  return { deck, sync, select, source, stop }
}

test('F50-AC206: Given the registered window, When text comes from another origin, Then only a trusted reply requests and applies a translation', () => {
  const a = embed()
  const { source, stop } = setup(a)
  const text = a.text()
  a.send(text, other)
  expect(source.answered).not.toHaveBeenCalled()
  expect(source.get).not.toHaveBeenCalled()
  expect(a.postMessage).toHaveBeenCalledTimes(2)
  a.send(text)
  expect(a.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: text.id, texts: ['English'] },
    origin,
  )
  stop()
})

test('F50-AC206: Given two frames on the same page, When one sends the other request ID, Then each advances only on its own reply', () => {
  const a = embed()
  const b = embed()
  const { source, stop } = setup(a, b)
  const first = a.text()
  const second = b.text()
  b.send(first)
  expect(source.answered).not.toHaveBeenCalled()
  expect(source.get).not.toHaveBeenCalled()
  expect(a.postMessage).toHaveBeenCalledTimes(2)
  expect(b.postMessage).toHaveBeenCalledTimes(2)
  b.send(second)
  expect(b.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: second.id, texts: ['English'] },
    origin,
  )
  expect(a.postMessage).toHaveBeenCalledTimes(2)
  a.send(first)
  expect(a.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: first.id, texts: ['English'] },
    origin,
  )
  stop()
})

test('F50-AC206: Given a pending extraction, When a reply arrives after stop, Then no timer remains and no translation is requested or posted', () => {
  const a = embed()
  const { source, stop } = setup(a)
  const text = a.text()
  expect(vi.getTimerCount()).toBe(1)
  stop()
  expect(vi.getTimerCount()).toBe(0)
  a.send(text)
  expect(source.answered).not.toHaveBeenCalled()
  expect(source.get).not.toHaveBeenCalled()
  expect(a.postMessage).toHaveBeenCalledTimes(2)
})

test('F50-AC206: Given an extraction without a reply, When 15 seconds elapse, Then late text is ignored without restoring untouched content', () => {
  const a = embed()
  const { source, stop } = setup(a)
  const text = a.text()
  vi.advanceTimersByTime(15_000)
  a.send(text)
  a.send(page)
  expect(source.answered).not.toHaveBeenCalled()
  expect(source.get).not.toHaveBeenCalled()
  expect(a.postMessage).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
  stop()
})

test('F50-AC206: Given two posted translations, When only one acknowledgement has the correct origin, Then only the unconfirmed frame reverts at 15 seconds', () => {
  const a = embed()
  const b = embed()
  const { stop } = setup(a, b)
  const first = a.text()
  const second = b.text()
  a.send(first)
  b.send(second)
  a.send({ type: 'slide:translated', id: first.id }, other)
  b.send({ type: 'slide:translated', id: second.id })
  vi.advanceTimersByTime(14_999)
  expect(a.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: first.id, texts: ['English'] },
    origin,
  )
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(1)
  expect(a.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    origin,
  )
  expect(b.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id: second.id, texts: ['English'] },
    origin,
  )
  expect(vi.getTimerCount()).toBe(0)
  stop()
})

test.each([
  'deck origin',
  'src',
  'data-article-frame',
  'data-article-frame-page',
])(
  'F50-AC206: Given a registered frame, When its %s changes, Then stale text is ignored and the registration is removed',
  (attribute) => {
    const a = embed()
    const { deck, sync, source, stop } = setup(a)
    const text = a.text()
    switch (attribute) {
      case 'deck origin':
        deck.src = other + '/'
        break
      case 'src':
        a.frame.src = origin + '/#2'
        break
      case 'data-article-frame':
        a.box.dataset.articleFrame = other
        break
      case 'data-article-frame-page':
        a.box.dataset.articleFramePage = '2'
        break
    }
    a.send(text)
    sync()
    expect(vi.getTimerCount()).toBe(0)
    deck.src = origin + '/'
    a.frame.src = origin + '/#1'
    a.box.dataset.articleFrame = origin
    a.box.dataset.articleFramePage = '1'
    a.send(text)
    expect(source.answered).not.toHaveBeenCalled()
    expect(source.get).not.toHaveBeenCalled()
    expect(a.postMessage).toHaveBeenCalledTimes(2)
    stop()
  },
)

test('F50-AC206: Given an unchanged frame, When the observer scans twice, Then the frame receives only one text request', () => {
  const a = embed()
  const { sync, stop } = setup(a)
  sync()
  a.text()
  sync()
  a.send(page)
  expect(a.postMessage).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(1)
  stop()
})

test('F50-AC213: Given the original is selected, When the frame reports its page, Then the parent sends nothing', () => {
  const a = embed()
  const { select, stop } = setup(a)
  select({ kind: 'original', wasSeen: true })
  expect(a.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    origin,
  )
  a.postMessage.mockClear()
  a.send(page)
  expect(a.postMessage).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
  stop()
})
