import { getEventListeners } from 'node:events'
import { afterEach, expect, test, vi } from 'vitest'
import { TO_NOTES } from '../sticky-notes/notes-tab'
import { SLIDES_FIRST } from './slides-first'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function open(hash = '') {
  const marks = new Map<string, string>()
  const view = Object.assign(new EventTarget(), { scrollY: 0 })
  const page = Object.assign(new EventTarget(), {
    documentElement: {
      setAttribute: (name: string, value: string) => marks.set(name, value),
      removeAttribute: (name: string) => marks.delete(name),
    },
  })
  class Part {
    constructor(private readonly within: string) {}
    closest(selector: string) {
      return selector.split(', ').includes(this.within) ? this : null
    }
  }
  vi.stubGlobal('location', { hash })
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', view)
  vi.stubGlobal('Element', Part)
  await import('./slides-first-client')
  return {
    isMarked: () => marks.has(SLIDES_FIRST),
    listening: () => [
      ...getEventListeners(view, 'scroll'),
      ...getEventListeners(page, 'focusin'),
    ],
    scroll(y: number) {
      view.scrollY = y
      view.dispatchEvent(new Event('scroll'))
    },
    focus(within: string) {
      const event = new Event('focusin')
      Object.defineProperty(event, 'target', { value: new Part(within) })
      page.dispatchEvent(event)
    },
  }
}

test('F03-AC285: Given a page of slides, When it is moved by more than 8px, Then the mark goes for good, and nothing listens any more', async () => {
  const page = await open()
  expect(page.listening()).toHaveLength(2)
  page.scroll(8)
  expect(page.isMarked()).toBe(true)
  page.scroll(9)
  expect(page.isMarked()).toBe(false)
  expect(page.listening()).toEqual([])
  page.scroll(0)
  expect(page.isMarked()).toBe(false)
})

test.each(['.notes-tabs', '.slide-about', '.slide-lists', '.site-footer'])(
  'F03-AC285: Given a page of slides, When the focus comes to %s, and not when it is on the slides, Then the mark goes',
  async (part) => {
    const page = await open()
    page.focus('.stage')
    expect(page.isMarked()).toBe(true)
    page.focus(part)
    expect(page.isMarked()).toBe(false)
    expect(page.listening()).toEqual([])
  },
)

test('F03-AC285: Given an address that asks for the notes, When the page opens, Then it has no mark, and nothing listens', async () => {
  const page = await open(TO_NOTES)
  expect(page.isMarked()).toBe(false)
  expect(page.listening()).toEqual([])
})
