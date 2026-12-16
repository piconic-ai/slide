import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { watchArticleFrameTranslation } from './article-frame-translation-client'

const origin = 'https://d-public.example'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function embed(page: number) {
  let blank = true
  const child = {
    location: {
      get href(): string {
        if (blank) return 'about:blank'
        throw new DOMException('Cross-origin access', 'SecurityError')
      },
    },
    postMessage: vi.fn(),
  }
  const frame = Object.assign(new EventTarget(), {
    isConnected: true,
    src: origin + '/#' + page,
    contentWindow: child,
  })
  function send(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { origin, source: child, data }),
    )
  }
  return {
    box: {
      dataset: { articleFrame: origin, articleFramePage: String(page) },
      querySelector: () => frame,
    },
    post: child.postMessage,
    load() {
      blank = false
      frame.dispatchEvent(new Event('load'))
    },
    fail: () => send({ type: 'slide:page', page: page + 1 }),
    reply(texts: string[]) {
      send({ type: 'slide:page', page })
      const { id } = child.postMessage.mock.lastCall![0]
      send({ type: 'slide:text', id, page, texts })
    },
    confirm() {
      const { type, id } = child.postMessage.mock.lastCall![0]
      expect(type).toBe('slide:translation')
      send({ type: 'slide:translated', id })
    },
  }
}

function watch(...frames: ReturnType<typeof embed>[]) {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const boxes = frames.map((frame) => frame.box)
  const viewer = Object.assign(new EventTarget() as Element, {
    ownerDocument: { location: { origin: 'https://viewer.example' } },
    querySelector: () => ({ src: origin + '/' }),
    querySelectorAll: () => boxes,
    contains: (box: (typeof boxes)[number]) => boxes.includes(box),
  })
  const choice = createTranslationChoice()
  const states: string[] = []
  const stop = watchArticleFrameTranslation(viewer, {
    source: { answered: () => ['Sky'], get: async () => null },
    choice,
    target: 'en',
    caps: { maxSentences: 5, maxSentenceChars: 80, maxTotalChars: 200 },
    onNotice: (state) => states.push(state),
  })
  return { states, choice, stop }
}

test('F50-AC225: Given a frame that never loads, When 15 seconds pass, Then the row collapses without a message', () => {
  const frame = embed(3)
  const { states, stop } = watch(frame)
  vi.advanceTimersByTime(14_999)
  expect(states).toEqual(['reserved'])
  vi.advanceTimersByTime(1)
  expect(states).toEqual(['reserved', 'hidden'])
  expect(frame.post).not.toHaveBeenCalled()
  stop()
})

test('F50-AC225: Given a late load after timeout, When the child stays silent, Then the row waits another 15 seconds', () => {
  const frame = embed(3)
  const { states, stop } = watch(frame)
  vi.advanceTimersByTime(15_001)
  frame.load()
  vi.advanceTimersByTime(14_999)
  expect(states).toEqual(['reserved', 'hidden', 'reserved'])
  vi.advanceTimersByTime(1)
  expect(states.at(-1)).toBe('hidden')
  stop()
})

test('F50-AC225: Given a load before timeout, When the original deadline passes, Then the silent frame keeps its own deadline', () => {
  const frame = embed(3)
  const { states, stop } = watch(frame)
  vi.advanceTimersByTime(5000)
  frame.load()
  vi.advanceTimersByTime(14_999)
  expect(states).toEqual(['reserved'])
  vi.advanceTimersByTime(1)
  expect(states).toEqual(['reserved', 'hidden'])
  stop()
})

test.each([{ texts: [] }, { texts: ['Sky'] }])(
  'F50-AC225: Given excluded text $texts, When the frame replies, Then the row collapses',
  ({ texts }) => {
    const frame = embed(3)
    const { states, stop } = watch(frame)
    frame.load()
    frame.reply(texts)
    expect(states).toEqual(['reserved', 'hidden'])
    stop()
  },
)

test.each(['shown', 'hidden'] as const)(
  'F50-AC225 F50-AC226: Given one failed frame, When the other settles as %s, Then the row stays reserved until that result',
  (result) => {
    const first = embed(2)
    const second = embed(3)
    const { states, stop } = watch(first, second)
    first.load()
    second.load()
    first.fail()
    expect(states).toEqual(['reserved'])
    if (result === 'shown') {
      second.reply(['空'])
      second.confirm()
    } else second.fail()
    expect(states).toEqual(['reserved', result])
    stop()
  },
)

test('F50-AC213: Given a translated frame, When the reader selects original and then auto, Then the child restores the original and the row waits again', () => {
  const frame = embed(3)
  const { states, choice, stop } = watch(frame)
  frame.load()
  frame.reply(['空'])
  frame.confirm()
  choice.dispatch({ kind: 'original' })
  expect(states).toEqual(['reserved', 'shown', 'hidden'])
  expect(frame.post).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    origin,
  )
  choice.dispatch({ kind: 'auto' })
  expect(states.at(-1)).toBe('reserved')
  expect(frame.post).toHaveBeenLastCalledWith(
    { type: 'slide:page-request' },
    origin,
  )
  stop()
})
