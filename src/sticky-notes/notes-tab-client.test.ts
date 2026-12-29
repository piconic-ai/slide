import { afterEach, expect, test, vi } from 'vitest'
import { SLIDES_FIRST } from '../share/slides-first'
import { connectNotesTab, showNotes } from './notes-tab-client'

afterEach(() => vi.unstubAllGlobals())

/** The page of slides whose own place, under 80px for the author, is there in the window. */
function page(top = -120, sticky = true) {
  const attributes = new Map<string, string>()
  const held = () => sticky && attributes.has('data-notes-tab')
  const stage = {
    getBoundingClientRect: () => {
      const start = held() ? Math.max(0, top) : top
      return { top: start, bottom: start + 200 }
    },
  }
  const element = {
    getBoundingClientRect: () => ({ top: top - 80 }),
    querySelector: (selector: string) => (selector === '.stage' ? stage : null),
    hasAttribute: (name: string) => attributes.has(name),
    toggleAttribute: (name: string, isOn: boolean) =>
      isOn ? attributes.set(name, '') : attributes.delete(name),
    setAttribute: (name: string, to: string) => attributes.set(name, to),
    removeAttribute: (name: string) => attributes.delete(name),
  }
  const viewer = new EventTarget()
  const marks = new Set([SLIDES_FIRST])
  const root = { removeAttribute: (name: string) => marks.delete(name) }
  const row = {
    closest: (selector: string) => {
      if (selector === 'html') return root
      return selector === '.viewer' ? viewer : element
    },
  } as unknown as HTMLElement
  const scrollTo = vi.fn()
  vi.stubGlobal('window', { scrollY: 300, scrollTo })
  const frames: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => {
    frames.push(draw)
  })
  vi.stubGlobal('getComputedStyle', () => ({
    gridTemplateRows: '80px 200px 52px',
    getPropertyValue: () => (held() ? '1' : ''),
  }))
  return { row, viewer, attributes, scrollTo, frames, marks }
}

test('F03-AC285: Given slides first, When the reader chooses notes, Then the mark stays until that choice', () => {
  const { row, marks } = page()
  showNotes(row, false)
  expect(marks.has(SLIDES_FIRST)).toBe(true)
  showNotes(row, true)
  expect(marks.has(SLIDES_FIRST)).toBe(false)
})

test('F48-AC162: Given the overview, When notes are chosen and then dismissed, Then data-notes-tab is added and removed', () => {
  const { row, attributes } = page()
  showNotes(row, true)
  expect(attributes.get('data-notes-tab')).toBe('')
  showNotes(row, false)
  expect(attributes.has('data-notes-tab')).toBe(false)
})

test('F48-AC162: Given slides held at the upper edge, When the overview returns, Then the slides stay at the edge, also a frame later, on a page that is long enough for as long as the overview is there', () => {
  const { row, scrollTo, frames, attributes } = page()
  showNotes(row, true)
  expect(scrollTo).not.toHaveBeenCalled()
  expect(attributes.has('data-at-edge')).toBe(false)
  showNotes(row, false)
  // Sent from a pixel off, or Firefox would go on with a move that is under way.
  const places = () => scrollTo.mock.calls.splice(0).map(([to]) => to)
  const stay = [179, 180].map((top) => ({ top, behavior: 'instant' }))
  expect(places()).toEqual(stay)
  frames.splice(0).forEach((draw) => draw())
  expect(places()).toEqual(stay)
  showNotes(row, false)
  expect(attributes.has('data-at-edge')).toBe(true)
  expect(frames).toEqual([])
  showNotes(row, true)
  expect(attributes.has('data-at-edge')).toBe(false)
})

test('F48-AC162: Given a page on its way to the notes, When the overview returns before the slides are at the upper edge, Then it stops where it is', () => {
  const { row, scrollTo, frames, attributes } = page(50)
  showNotes(row, true)
  showNotes(row, false)
  frames.splice(0).forEach((draw) => draw())
  expect(scrollTo.mock.calls.map(([to]) => to.top)).toEqual([
    299, 300, 299, 300,
  ])
  expect(attributes.size).toBe(0)
})

test('F48-AC162: Given slides that are never held, When the reader switches to notes and back, Then the page stays put', () => {
  const { row, scrollTo, frames, attributes } = page(-120, false)
  showNotes(row, true)
  showNotes(row, false)
  expect(scrollTo).not.toHaveBeenCalled()
  expect(frames).toEqual([])
  expect(attributes.size).toBe(0)
})

test('F48-AC162: Given tabs outside a slide page, When the selection changes, Then nothing moves', () => {
  const row = { closest: () => null } as unknown as HTMLElement
  const scrollTo = vi.fn()
  vi.stubGlobal('window', { scrollTo })
  showNotes(row, true)
  showNotes(row, false)
  expect(scrollTo).not.toHaveBeenCalled()
})

test('F48-AC155: Given a day of the activity that led to the notes, or a note that is stuck, When the page hears of it, Then the notes are chosen, and it hears how many there are', () => {
  const { row, viewer, attributes } = page()
  const tell = { hasNotes: vi.fn(), choose: vi.fn() }
  const disconnect = connectNotesTab(row, tell)
  expect(tell.choose).not.toHaveBeenCalled()
  const counted = (detail: number) =>
    viewer.dispatchEvent(new CustomEvent('viewer-notes-changed', { detail }))
  counted(2)
  counted(0)
  expect(tell.hasNotes.mock.calls).toEqual([[true], [false]])
  viewer.dispatchEvent(new Event('viewer-note-stuck'))
  expect(tell.choose.mock.calls).toEqual([[true]])
  disconnect()
  viewer.dispatchEvent(new Event('viewer-note-stuck'))
  expect(tell.choose).toHaveBeenCalledOnce()
  attributes.set('data-notes-tab', '')
  connectNotesTab(row, tell)
  expect(tell.choose).toHaveBeenCalledTimes(2)
})
