import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readingPageSources } from './reading-geometry'
import { observeReadingPages } from './reading-pages-client'
import {
  observeReadingColumn,
  observeReadingScroll,
} from './reading-scroll-client'

vi.mock('./reading-pages-client', () => ({ observeReadingPages: vi.fn() }))

function readingArea(tops = [-100, 10], onRemove = () => {}) {
  const events = new EventTarget()
  const pages = {
    scrollTop: 0,
    clientHeight: 600,
    scrollHeight: 1000,
    querySelector: (selector: string) =>
      selector === '.reading-page' && tops.length
        ? {
            getBoundingClientRect: () => ({
              top: 10 - pages.scrollTop,
              height: 188,
            }),
          }
        : null,
    querySelectorAll: (selector: string) =>
      selector === '.reading-page'
        ? tops.map((top) => ({ getBoundingClientRect: () => ({ top }) }))
        : [],
    getBoundingClientRect: () => ({ top: 10 }),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener(type: string, listener: EventListener) {
      events.removeEventListener(type, listener)
      onRemove()
    },
  } as unknown as HTMLElement
  return { pages, scroll: () => events.dispatchEvent(new Event('scroll')) }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: '12px' }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.mocked(observeReadingPages).mockReset()
})

it.each([
  { id: 'F49-AC20', total: 5, label: '2/5' },
  { id: 'F49-AC40', total: null, label: '2' },
])(
  '$id: Given page two and total $total When scrolling Then show $label',
  ({ total, label }) => {
    const { pages, scroll } = readingArea()
    const setLabel = vi.fn()
    const stop = observeReadingScroll(pages, () => total, setLabel)
    scroll()
    expect(setLabel.mock.calls).toEqual([[label]])
    stop()
  },
)

it('F49-AC19: Given page three nearest the top When scrolling within one pixel of the bottom Then show page five', () => {
  const { pages, scroll } = readingArea([-390, -190, 10, 210, 410])
  const setLabel = vi.fn()
  const stop = observeReadingScroll(pages, () => 5, setLabel)
  pages.scrollTop = 398
  scroll()
  pages.scrollTop = 399
  scroll()
  pages.scrollTop = 400
  scroll()
  expect(setLabel.mock.calls).toEqual([['3/5'], ['5/5'], ['5/5']])
  stop()
})

it('F49-AC21/F49-AC22: Given a visible label When scrolling again Then hide it 1200 ms after the latest scroll', () => {
  const { pages, scroll } = readingArea()
  const setLabel = vi.fn()
  const stop = observeReadingScroll(pages, () => 5, setLabel)
  scroll()
  vi.advanceTimersByTime(1199)
  expect(setLabel.mock.calls).toEqual([['2/5']])
  scroll()
  vi.advanceTimersByTime(1199)
  expect(setLabel.mock.calls).toEqual([['2/5'], ['2/5']])
  vi.advanceTimersByTime(1)
  expect(setLabel.mock.calls).toEqual([['2/5'], ['2/5'], ['']])
  stop()
})

it('F49-AC19: Given no frames When scrolling Then leave the label alone', () => {
  const { pages, scroll } = readingArea([])
  const setLabel = vi.fn()
  const stop = observeReadingScroll(pages, () => 5, setLabel)
  scroll()
  vi.advanceTimersByTime(1200)
  expect(setLabel).not.toHaveBeenCalled()
  stop()
})

it('F49-AC21: Given a pending hide When stopped Then ignore later scrolls and cancel the hide', () => {
  const { pages, scroll } = readingArea()
  const setLabel = vi.fn()
  const stop = observeReadingScroll(pages, () => 5, setLabel)
  scroll()
  stop()
  scroll()
  vi.advanceTimersByTime(1200)
  expect(setLabel.mock.calls).toEqual([['2/5']])
})

it('F49-AC20: Given a column When the total arrives Then update the sources and scroll label', () => {
  const { pages, scroll } = readingArea()
  const ports = { setSources: vi.fn(), setLabel: vi.fn(), setMounted: vi.fn() }
  const stop = observeReadingColumn(pages, ports)
  const [observedPages, update] = vi.mocked(observeReadingPages).mock.calls[0]
  expect(observedPages).toBe(pages)
  const url = 'https://example.org/deck'
  update({ url, count: null, total: null })
  expect(ports.setSources).toHaveBeenLastCalledWith(readingPageSources(url, 1))
  update({ url, count: 5, total: 5 })
  expect(ports.setSources).toHaveBeenLastCalledWith(readingPageSources(url, 5))
  scroll()
  expect(ports.setLabel).toHaveBeenLastCalledWith('2/5')
  stop()
})

it.each([
  [null, '3'],
  [5, '3/5'],
] as const)(
  'F49-AC40: Given five frames and reported total %s When scrolling to page three Then show %s',
  (total, label) => {
    const { pages, scroll } = readingArea([-390, -190, 10, 210, 410])
    const ports = {
      setSources: vi.fn(),
      setLabel: vi.fn(),
      setMounted: vi.fn(),
    }
    const stop = observeReadingColumn(pages, ports)
    const url = 'https://example.org/deck'
    vi.mocked(observeReadingPages).mock.calls[0][1]({ url, count: 5, total })
    expect(ports.setSources).toHaveBeenLastCalledWith(
      [1, 2, 3, 4, 5].map((page) => url + '#' + page),
    )
    scroll()
    expect(ports.setLabel).toHaveBeenLastCalledWith(label)
    stop()
  },
)

it('F49-AC19: Given an observed column When stopped Then remove scrolling, stop observing pages and clear the label in order', () => {
  const calls: string[] = []
  const { pages } = readingArea(undefined, () => {
    calls.push('scroll')
  })
  vi.mocked(observeReadingPages).mockReturnValue(() => {
    calls.push('pages')
  })
  const stop = observeReadingColumn(pages, {
    setSources: vi.fn(),
    setMounted: vi.fn(),
    setLabel: (label) => {
      calls.push(label)
    },
  })
  stop()
  expect(calls).toEqual(['scroll', 'pages', ''])
})

it('F49-AC19: Given no viewer When the column stops Then clear the label', () => {
  vi.mocked(observeReadingPages).mockReturnValue(undefined)
  const { pages } = readingArea()
  const setLabel = vi.fn()
  const stop = observeReadingColumn(pages, {
    setSources: vi.fn(),
    setLabel,
    setMounted: vi.fn(),
  })
  stop()
  expect(setLabel.mock.calls).toEqual([['']])
})

it('F49-AC48: Given 1000 pages When scrolling and resizing Then publish only changed frame lists until observation stops', () => {
  const { pages, scroll } = readingArea()
  let resize!: () => void
  const disconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const setMounted = vi.fn()
  const stop = observeReadingColumn(pages, {
    setMounted,
    setSources: vi.fn(),
    setLabel: vi.fn(),
  })
  const update = vi.mocked(observeReadingPages).mock.calls[0][1]
  const url = 'https://example.org/deck'
  update({ url, count: 1000, total: 1000 })
  scroll()
  pages.scrollTop = 20001
  scroll()
  pages.scrollTop++
  scroll()
  Object.assign(pages, { clientHeight: 200 })
  resize()
  update({ url, count: 103, total: 103 })
  stop()
  pages.scrollTop = 0
  scroll()
  expect(disconnect).toHaveBeenCalledTimes(1)
  expect(setMounted.mock.calls).toEqual([
    [[1, 2, 3, 4, 5, 6]],
    [[1, 2, 3, 4, 5, 6, 99, 100, 101, 102, 103, 104, 105, 106, 107]],
    [[1, 2, 3, 4, 5, 6, 99, 100, 101, 102, 103]],
    [null],
  ])
})

it('F49-AC51: Given shown frames When scrolling down and back and reducing the count Then keep the nearest ten outside the window and discard missing pages', () => {
  const { pages, scroll } = readingArea()
  const setMounted = vi.fn()
  const stop = observeReadingColumn(pages, {
    setMounted,
    setSources: vi.fn(),
    setLabel: vi.fn(),
  })
  const update = vi.mocked(observeReadingPages).mock.calls[0][1]
  const url = 'https://example.org/deck'
  update({ url, count: 100, total: 100 })
  for (const top of [1200, 3000, 0]) {
    pages.scrollTop = top
    scroll()
  }
  update({ url, count: 9, total: 9 })
  stop()
  expect(setMounted.mock.calls).toEqual([
    [[1, 2, 3, 4, 5, 6]],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]],
    [[3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21]],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17]],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9]],
    [null],
  ])
})
