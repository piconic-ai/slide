import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from '../share/translation-choice-client'
import { watchArticleFrameTranslation } from './article-frame-translation-client'
import { mountArticleFrames } from './article-frames-client'

const origin = 'https://d-public.example'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function createFrame(page: number, remove: () => void) {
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
  function send(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { origin, source: child, data }),
    )
  }
  const frame = Object.assign(new EventTarget(), {
    contentWindow: child,
    src: '',
    isConnected: true,
    getAttribute: () => null,
    setAttribute(name: string, value: string) {
      if (name === 'src') frame.src = value
    },
    remove() {
      frame.isConnected = false
      remove()
    },
    translate() {
      blank = false
      frame.dispatchEvent(new Event('load'))
      send({ type: 'slide:page', page })
      const { id } = child.postMessage.mock.lastCall![0]
      send({ type: 'slide:text', id, page, texts: ['空'] })
      expect(child.postMessage).toHaveBeenLastCalledWith(
        { type: 'slide:translation', id, texts: ['Sky'] },
        origin,
      )
      send({ type: 'slide:translated', id })
    },
  })
  return frame
}

function embed(page: number, changed: () => void) {
  let frame: ReturnType<typeof createFrame> | null = null
  let top = 0
  const link = {
    dataset: { articleJump: String(page) },
    getAttribute: () => 'Page',
  }
  const dataset: DOMStringMap = {
    articleFrame: origin,
    articleFramePage: String(page),
  }
  return {
    dataset,
    style: { setProperty: vi.fn(), removeProperty: vi.fn() },
    getBoundingClientRect: () => ({ top, bottom: top + 10, width: 420 }),
    querySelector: (selector: string) =>
      selector.includes('article-jump') ? link : frame,
    ownerDocument: {
      createElement: () =>
        createFrame(page, () => {
          frame = null
          changed()
        }),
    },
    insertBefore(next: ReturnType<typeof createFrame>) {
      frame = next
      changed()
    },
    current: () => frame,
    move(value: number) {
      top = value
      window.dispatchEvent(new Event('scroll'))
    },
  }
}

function setup(...pages: number[]) {
  vi.useFakeTimers()
  let draw: FrameRequestCallback | undefined
  const view = Object.assign(new EventTarget(), {
    innerHeight: 100,
    requestAnimationFrame(callback: FrameRequestCallback) {
      draw = callback
      return 1
    },
    cancelAnimationFrame: vi.fn(),
  })
  vi.stubGlobal('window', view)
  class Observer {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  let sync: () => void
  vi.stubGlobal(
    'MutationObserver',
    class extends Observer {
      constructor(callback: () => void) {
        super()
        sync = callback
      }
    },
  )
  let dirty = false
  function changed() {
    dirty = true
  }
  const boxes = pages.map((page) => embed(page, changed))
  const article = new EventTarget() as HTMLElement
  Object.assign(article, {
    ownerDocument: {
      body: {},
      defaultView: view,
      location: { origin: 'https://viewer.example' },
    },
    closest: () => article,
    querySelector: () => ({ src: origin + '/' }),
    querySelectorAll: () => boxes,
    contains: (box: (typeof boxes)[number]) => boxes.includes(box),
  })
  // Deliver child mutations after the window has installed its load deadline.
  function flush(observerDelay = 0) {
    const callback = draw
    draw = undefined
    callback?.(0)
    if (observerDelay) vi.advanceTimersByTime(observerDelay)
    if (dirty) sync()
    dirty = false
  }
  const states: string[] = []
  const stopWindow = mountArticleFrames(article)
  const stopTranslation = watchArticleFrameTranslation(article, {
    source: { answered: () => ['Sky'], get: async () => null },
    choice: createTranslationChoice(),
    target: 'en',
    caps: { maxSentences: 5, maxSentenceChars: 80, maxTotalChars: 200 },
    onNotice: (state) => states.push(state),
  })
  // Keep the two timers on distinct ticks so removal cancels the later one.
  flush(1)
  return { boxes, states, flush, stopWindow, stopTranslation }
}

test('F50-AC211 F50-AC225: Given a stalled frame, When the window removes it at the deadline, Then the row stays hidden', () => {
  const { boxes, states, flush, stopWindow, stopTranslation } = setup(3)
  vi.advanceTimersByTime(14_998)
  expect(boxes[0].current()).not.toBeNull()
  expect(states).toEqual(['reserved'])
  vi.advanceTimersByTime(1)
  expect(boxes[0].current()).toBeNull()
  flush()
  expect(states).toEqual(['reserved', 'hidden'])
  vi.advanceTimersByTime(15_000)
  flush()
  expect(states).toEqual(['reserved', 'hidden'])
  stopWindow()
  stopTranslation()
})

test('F50-AC225 F50-AC226: Given one load error, When another frame translates, Then the row is shown', () => {
  const { boxes, states, flush, stopWindow, stopTranslation } = setup(2, 3)
  boxes[0].current()!.dispatchEvent(new Event('error'))
  flush()
  expect(states).toEqual(['reserved'])
  boxes[1].current()!.translate()
  expect(states).toEqual(['reserved', 'shown'])
  stopWindow()
  stopTranslation()
})

test('F50-AC211 F50-AC226: Given a translated frame, When it leaves and returns, Then the row reserves space until its replacement translates', () => {
  const { boxes, states, flush, stopWindow, stopTranslation } = setup(3)
  const [box] = boxes
  const first = box.current()!
  first.translate()
  box.move(201)
  flush()
  expect(box.current()).toBeNull()
  expect(states).toEqual(['reserved', 'shown', 'reserved'])
  box.move(0)
  flush()
  expect(box.current()).not.toBe(first)
  box.current()!.translate()
  expect(states).toEqual(['reserved', 'shown', 'reserved', 'shown'])
  stopWindow()
  stopTranslation()
})

test('F50-AC211 F50-AC225: Given a failed visit, When the box leaves or the window stops, Then the failure clears and a revisit starts reserved', () => {
  const { boxes, states, flush, stopWindow, stopTranslation } = setup(3)
  const [box] = boxes
  box.current()!.dispatchEvent(new Event('error'))
  flush()
  expect(states).toEqual(['reserved', 'hidden'])
  expect(box.dataset.articleFrameFailed).toBeDefined()
  box.move(201)
  flush()
  expect(box.dataset.articleFrameFailed).toBeUndefined()
  box.move(0)
  flush()
  expect(states).toEqual(['reserved', 'hidden', 'reserved'])
  box.current()!.dispatchEvent(new Event('error'))
  flush()
  expect(box.dataset.articleFrameFailed).toBeDefined()
  stopWindow()
  expect(box.dataset.articleFrameFailed).toBeUndefined()
  stopTranslation()
})
