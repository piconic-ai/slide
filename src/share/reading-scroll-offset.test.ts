import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { observeReadingPages } from './reading-pages-client'
import { observeReadingColumn } from './reading-scroll-client'
import { listenReadingTranslation } from './reading-translation-listen-client'
import { verifyReadingFrames } from './reading-verify-client'

const update = vi.hoisted(() => vi.fn())
vi.mock('./reading-pages-client', () => ({ observeReadingPages: vi.fn() }))
vi.mock('./reading-translation-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./reading-translation-client')>()),
  watchReadingTranslation: () => ({ update, dispose: vi.fn() }),
}))

beforeEach(() => {
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { clearTimeout: vi.fn() }),
  )
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: '12px' }))
  class Observer {
    observe() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer)
  vi.stubGlobal('MutationObserver', Observer)
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

test.each([
  [0, 0, 100, 4],
  [1, 0, 101, 5],
  [35, 0, 135, 5],
  [36, 0, 136, 5],
  [37, 1, 136, 5],
  [336, 300, 136, 8],
])(
  'F49-AC66: Given 12px padding and a 24px notice at scrollTop %i When measuring the column and mounting late Then both report top %i, height %i and last page %i',
  (scrollTop, top, height, last) => {
    const boxes = Array.from({ length: 10 }, (_, index) => ({
      getBoundingClientRect: () => ({
        top: 56 + 36 + index * 100 - scrollTop,
        height: 88,
      }),
    }))
    const pages = Object.assign(new EventTarget(), {
      scrollTop,
      clientHeight: 136,
      children: [{ className: 'reading-translation-notice' }, ...boxes],
      getBoundingClientRect: () => ({ top: 56 }),
      querySelector: (selector: string) =>
        selector === '.reading-page' ? boxes[0] : null,
      querySelectorAll: (selector: string) =>
        selector === ':scope > .reading-page' ? boxes : [],
    }) as unknown as HTMLElement
    const onPosition = vi.fn()
    const setMounted = vi.fn()
    const stop = observeReadingColumn(pages, {
      setLabel: vi.fn(),
      setSources: vi.fn(),
      setMounted,
      onPosition,
    })
    vi.mocked(observeReadingPages).mock.calls[0][1]({
      url: 'https://deck.example/',
      count: 10,
      total: 10,
    })
    const listener = listenReadingTranslation(
      new EventTarget(),
      () => pages,
      {
        target: 'en',
        caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
        source: { answered: () => undefined, get: vi.fn() },
      },
      true,
    )
    const first = top === 300 ? 2 : 1
    const expected = {
      count: 10,
      scrollTop: top,
      viewportHeight: height,
      stride: 100,
      range: { first, last },
    }
    expect(onPosition).toHaveBeenCalledWith(expected)
    expect(update).toHaveBeenCalledWith(expected)
    expect(setMounted).toHaveBeenCalledWith(
      Array.from({ length: last - first + 1 }, (_, i) => first + i),
    )
    listener.dispose()
    stop()
  },
)

test('F49-AC66: Given a notice before page one When the second frame reports the first signature Then verification turns exactly once', () => {
  const origin = 'https://deck.example'
  const boxes = [{}, {}]
  const child = { postMessage: vi.fn() }
  const frame = {
    dataset: {},
    contentWindow: child,
    closest: () => boxes[1],
  }
  const pages = {
    children: [{ className: 'reading-translation-notice' }, ...boxes],
    contains: (node: unknown) => node === frame,
    querySelectorAll: (selector: string) =>
      selector === ':scope > .reading-page' ? boxes : [frame],
  } as unknown as HTMLElement
  const stop = verifyReadingFrames(pages, origin, () => ['one', 'two'], {
    schedule: () => vi.fn(),
  })
  function send(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { source: child, origin, data }),
    )
  }
  send({ type: 'slide:page' })
  send({ type: 'slide:sign', id: 1, signature: 'one' })
  send({ type: 'slide:sign', id: 2, signature: 'two' })
  const turns = child.postMessage.mock.calls.filter(
    ([message]) => message.type === 'slide:turn',
  )
  expect(turns).toEqual([[{ type: 'slide:turn', turn: 'next' }, origin]])
  expect(frame.dataset).not.toHaveProperty('verifying')
  stop()
})
