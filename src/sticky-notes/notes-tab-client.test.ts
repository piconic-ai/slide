import { afterEach, expect, test, vi } from 'vitest'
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
  const row = {
    closest: (selector: string) => (selector === '.viewer' ? viewer : element),
  } as unknown as HTMLElement
  const scrollBy = vi.fn()
  vi.stubGlobal('window', { scrollBy })
  vi.stubGlobal('getComputedStyle', () => ({
    gridTemplateRows: '80px 200px 52px',
    getPropertyValue: () => (held() ? '1' : ''),
  }))
  return { row, viewer, attributes, scrollBy }
}

test('F48-AC162: Given the overview, When notes are chosen and then dismissed, Then data-notes-tab is added and removed', () => {
  const { row, attributes } = page()
  showNotes(row, true)
  expect(attributes.get('data-notes-tab')).toBe('')
  showNotes(row, false)
  expect(attributes.has('data-notes-tab')).toBe(false)
})

test('F48-AC162: Given slides held at the upper edge, When the overview returns, Then the slides stay at the edge instantly, on a page that is long enough for as long as the overview is there', () => {
  const { row, scrollBy, attributes } = page()
  showNotes(row, true)
  expect(scrollBy).not.toHaveBeenCalled()
  expect(attributes.has('data-at-edge')).toBe(false)
  showNotes(row, false)
  showNotes(row, false)
  expect(attributes.has('data-at-edge')).toBe(true)
  expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: -120,
    behavior: 'instant',
  })
})

test.each([
  ['slides below the upper edge', 50, true],
  ['slides that are never held', -120, false],
])(
  'F48-AC162: Given %s, When the reader switches to notes and back, Then the page stays put',
  (_, top, sticky) => {
    const { row, scrollBy, attributes } = page(top, sticky)
    showNotes(row, true)
    showNotes(row, false)
    expect(scrollBy).not.toHaveBeenCalled()
    expect(attributes.size).toBe(0)
  },
)

test('F48-AC162: Given tabs outside a slide page, When the selection changes, Then nothing moves', () => {
  const row = { closest: () => null } as unknown as HTMLElement
  const scrollBy = vi.fn()
  vi.stubGlobal('window', { scrollBy })
  showNotes(row, true)
  showNotes(row, false)
  expect(scrollBy).not.toHaveBeenCalled()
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
