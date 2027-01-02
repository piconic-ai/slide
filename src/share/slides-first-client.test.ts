import { getEventListeners } from 'node:events'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TO_NOTES } from '../sticky-notes/notes-tab'
import { SLIDES_FIRST } from './slides-first'

// The picture of the first page has a test of its own.
vi.mock('./first-picture-client', () => ({ showFirstPicture() {} }))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

class Part {
  constructor(private readonly within: string) {}
  closest(selector: string) {
    return selector.split(', ').includes(this.within) ? this : null
  }
}

async function open(hash = '') {
  const marks = new Map<string, string>()
  const view = Object.assign(new EventTarget(), { scrollY: 0 })
  const page = Object.assign(new EventTarget(), {
    activeElement: null as Part | null,
    documentElement: {
      setAttribute: (name: string, value: string) => marks.set(name, value),
      removeAttribute: (name: string) => marks.delete(name),
    },
  })
  vi.stubGlobal('location', { hash })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', view)
  await import('./slides-first-client')
  return {
    isMarked: () => marks.has(SLIDES_FIRST),
    listening: () => [
      ...getEventListeners(view, 'scroll'),
      ...getEventListeners(page, 'focusin'),
      ...getEventListeners(view, 'blur'),
    ],
    scroll(y: number) {
      view.scrollY = y
      view.dispatchEvent(new Event('scroll'))
    },
    /** The page is told of its own parts, and of its frames only that it lost the focus. */
    focus(within: string, isFrame = false) {
      page.activeElement = new Part(within)
      if (isFrame) view.dispatchEvent(new Event('blur'))
      else page.dispatchEvent(new Event('focusin'))
      vi.runAllTimers()
    },
  }
}

test('F03-AC285: Given a page of slides, When it is moved by more than 8px, Then the mark goes for good, and nothing listens any more', async () => {
  const page = await open()
  expect(page.listening()).toHaveLength(3)
  page.scroll(8)
  expect(page.isMarked()).toBe(true)
  page.scroll(9)
  expect(page.isMarked()).toBe(false)
  expect(page.listening()).toEqual([])
  page.scroll(0)
  expect(page.isMarked()).toBe(false)
})

test.each([
  ['.notes-tabs'],
  ['.slide-about'],
  ['.slide-lists'],
  ['.site-footer'],
  ['.slide-about', true],
])(
  'F03-AC285: Given a page of slides, When the focus comes to %s (a frame there: %s), and not when it is on the slides, Then the mark goes',
  async (part, isFrame = false) => {
    const page = await open()
    page.focus('.stage', true)
    expect(page.isMarked()).toBe(true)
    page.focus(part, isFrame)
    expect(page.isMarked()).toBe(false)
    expect(page.listening()).toEqual([])
  },
)

test('F03-AC285: Given an address that asks for the notes, When the page opens, Then it has no mark, and nothing listens', async () => {
  const page = await open(TO_NOTES)
  expect(page.isMarked()).toBe(false)
  expect(page.listening()).toEqual([])
})
