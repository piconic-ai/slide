import { afterEach, expect, test, vi } from 'vitest'
import { watchArticleFrameWindow } from './article-frame-window-client'
import { mountArticleFrames } from './article-frames-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function layout() {
  vi.useFakeTimers()
  const draws = new Set<FrameRequestCallback>()
  const view = Object.assign(new EventTarget(), {
    innerHeight: 100,
    requestAnimationFrame(callback: FrameRequestCallback) {
      draws.add(callback)
      return 1
    },
    cancelAnimationFrame: () => draws.clear(),
  })
  vi.stubGlobal('window', view)
  const disconnect = vi.fn()
  const observers: (() => void)[] = []
  class Observer {
    constructor(callback: () => void) {
      observers.push(callback)
    }
    observe = vi.fn()
    disconnect = disconnect
  }
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('IntersectionObserver', Observer)
  const article = Object.assign(new EventTarget() as HTMLElement, {
    ownerDocument: { body: {}, defaultView: view },
  })
  function draw() {
    for (const callback of [...draws]) {
      draws.delete(callback)
      callback(0)
    }
  }
  const scroll = () => view.dispatchEvent(new Event('scroll'))
  return { article, draw, draws, scroll, observers, disconnect, view }
}

function setup() {
  const screen = layout()
  const { article, draw } = screen
  const tops = [0, 20, 40, 60, 80]
  const boxes = tops.map((_, slot) =>
    Object.assign(new EventTarget() as HTMLElement, {
      getBoundingClientRect: () => ({
        top: tops[slot],
        bottom: tops[slot] + 10,
      }),
    }),
  )
  const starts: number[] = []
  const frames: {
    remove: ReturnType<typeof vi.fn>
    load: () => void
    fail: () => void
  }[] = []
  const stop = watchArticleFrameWindow(article, {
    boxes,
    create(slot) {
      starts.push(slot)
      const remove = vi.fn()
      const frame = Object.assign(new EventTarget() as HTMLIFrameElement, {
        remove,
      })
      // Keep callbacks even after cancellation to simulate already dispatched events.
      const callbacks = new Map<string, () => void>()
      Object.assign(frame, {
        addEventListener: (name: string, callback: () => void) =>
          callbacks.set(name, callback),
      })
      frames.push({
        remove,
        load: () => callbacks.get('load')!(),
        fail: () => callbacks.get('error')!(),
      })
      return frame
    },
  })
  draw()
  return { ...screen, starts, frames, tops, stop }
}

test('F50-AC211: Given two loads, When scrolling out and back, Then removal frees one slot and late events cannot settle its replacement', () => {
  const { starts, frames, tops, draw, scroll, stop } = setup()
  expect(starts).toEqual([0, 1])
  tops[0] = -111
  scroll()
  draw()
  expect(frames[0].remove).toHaveBeenCalledOnce()
  expect(starts).toEqual([0, 1, 2])
  tops[0] = 0
  frames[1].load()
  draw()
  expect(starts).toEqual([0, 1, 2, 0])
  frames[0].load()
  frames[0].fail()
  frames[1].load()
  scroll()
  draw()
  expect(starts).toEqual([0, 1, 2, 0])
  frames[3].load()
  draw()
  expect(starts).toEqual([0, 1, 2, 0, 3])
  stop()
})

test('F50-AC211: Given a failure and a stalled frame, When the deadline passes, Then each releases capacity once without restarting in place', () => {
  const { starts, frames, draw, stop } = setup()
  vi.advanceTimersByTime(14_999)
  draw()
  expect(starts).toEqual([0, 1])
  frames[0].fail()
  draw()
  expect(starts).toEqual([0, 1, 2])
  vi.advanceTimersByTime(1)
  frames[1].load()
  draw()
  expect(starts).toEqual([0, 1, 2, 3])
  expect(frames[0].remove).toHaveBeenCalledOnce()
  expect(frames[1].remove).toHaveBeenCalledOnce()
  stop()
})

test('F50-AC211: Given a layout shift and resize, When stopped with a draw pending, Then all frames and observers detach and no work resumes', () => {
  const {
    tops,
    frames,
    observers,
    view,
    draw,
    draws,
    stop,
    scroll,
    disconnect,
  } = setup()
  frames[0].load()
  draw()
  tops[1] = 201
  observers[1]()
  draw()
  expect(frames[1].remove).toHaveBeenCalledOnce()
  tops[2] = 201
  observers[0]()
  draw()
  expect(frames[2].remove).toHaveBeenCalledOnce()
  view.dispatchEvent(new Event('resize'))
  expect(draws.size).toBe(1)
  stop()
  expect(disconnect).toHaveBeenCalledTimes(3)
  for (const frame of frames) expect(frame.remove).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  scroll()
  view.dispatchEvent(new Event('resize'))
  frames[3].load()
  expect(draws.size).toBe(0)
})

test('F50-AC211 F26-AC122: Given repeated pages and changed targets, When capacity opens, Then only boxes still matching the deck and jump load', () => {
  const { article, draw } = layout()
  const origin = 'https://d-public.example'
  const deck = { src: origin + '/' }
  const frames: EventTarget[] = []
  const addresses: string[] = []
  const boxes = ['007', '7', '8', '9', '10', '11'].map((page) => {
    const link = {
      dataset: { articleJump: String(Number(page)) },
      getAttribute: () => 'Page',
    }
    return {
      link,
      dataset: { articleFrame: origin, articleFramePage: page },
      style: { setProperty: vi.fn(), removeProperty: vi.fn() },
      getBoundingClientRect: () => ({ top: 0, bottom: 10, width: 420 }),
      querySelector: (selector: string) =>
        selector === 'iframe' ? null : link,
      ownerDocument: {
        createElement: () =>
          Object.assign(new EventTarget(), {
            getAttribute: () => null,
            setAttribute(name: string, value: string) {
              if (name === 'src') addresses.push(value)
            },
            remove: vi.fn(),
          }),
      },
      insertBefore: (frame: EventTarget) => frames.push(frame),
    }
  })
  Object.assign(article.ownerDocument, {
    location: { origin: 'https://viewer.example' },
  })
  Object.assign(article, {
    closest: () => ({ querySelector: () => deck }),
    contains: (box: (typeof boxes)[number]) => boxes.includes(box),
    querySelectorAll: () => boxes,
  })
  const stop = mountArticleFrames(article)
  draw()
  expect(addresses).toEqual([origin + '/#7', origin + '/#7'])
  boxes[2].dataset.articleFrame = origin + '/'
  boxes[3].link.dataset.articleJump = '10'
  frames[0].dispatchEvent(new Event('load'))
  draw()
  draw()
  draw()
  expect(addresses).toEqual([origin + '/#7', origin + '/#7', origin + '/#10'])
  deck.src = 'https://d-other.example/'
  frames[1].dispatchEvent(new Event('load'))
  draw()
  expect(addresses).toHaveLength(3)
  stop()
})
