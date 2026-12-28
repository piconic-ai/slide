import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { connectNotesTab, showNotes } from './notes-tab-client'

let scrollBy: ReturnType<typeof vi.fn>
let isCalm = false
/** Tells that the title has another height. */
let titled: () => void
const observing = { observe: vi.fn(), disconnect: vi.fn() }
beforeEach(() => {
  isCalm = false
  vi.clearAllMocks()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(tell: () => void) {
        titled = tell
      }
      observe = observing.observe
      disconnect = observing.disconnect
    },
  )
  scrollBy = vi.fn()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 664, scrollBy }),
  )
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => {
    draw()
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('matchMedia', () => ({ matches: isCalm }))
  // What the stylesheet leaves under the title.
  vi.stubGlobal('getComputedStyle', ({ left }: { left: () => number }) => ({
    maxHeight: `${left()}px`,
  }))
})
afterEach(() => vi.unstubAllGlobals())

const deaf = () => ({ hasNotes: vi.fn(), choose: vi.fn() })
const AS_USUAL = {
  slides: 148,
  above: 444,
  notes: 300,
  isWide: false,
  /** Where the slides are once the page is as low as it can be. */
  lowest: 0,
}

/** The page of slides at a height of the window, with notes under its title. */
function page(given: Partial<typeof AS_USUAL> = {}) {
  const now = { ...AS_USUAL, ...given }
  const attributes = new Map<string, string>()
  const style = new Map<string, string>()
  /** As high as the stylesheet lets them be. */
  const height = () =>
    attributes.get('data-notes-tab') === 'scroll'
      ? Math.min(now.notes, window.innerHeight - now.above)
      : now.notes
  const parts: Record<string, () => object> = {
    '.stage': () => ({ top: now.slides }),
    '.papers': () => {
      const top = now.slides + now.above
      return { top, bottom: top + height() }
    },
  }
  const element = {
    style: { setProperty: (name: string, to: string) => style.set(name, to) },
    querySelector: (selector: string) => ({
      getBoundingClientRect: parts[selector],
      left: () => window.innerHeight - now.above,
    }),
    // The title, and the line over it.
    querySelectorAll: () => [{}, {}],
    hasAttribute: (name: string) => attributes.has(name),
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, to: string) => {
      attributes.set(name, to)
      // The page is no longer as high as it was, and its end is at that of the window.
      if (to === 'scroll' && now.slides < -200) now.slides = now.lowest
    },
    toggleAttribute: (name: string, isOn: boolean) =>
      isOn ? attributes.set(name, '') : attributes.delete(name),
  }
  const viewer = new EventTarget()
  const row = {
    closest: (selector: string) => (selector === '.viewer' ? viewer : element),
    getClientRects: () => (now.isWide ? [] : [{}]),
  } as unknown as HTMLElement
  const tab = () => attributes.get('data-notes-tab') ?? null
  return { row, viewer, tab, style, attributes, now }
}

test('F48-AC159: Given notes that go on below the window, When they are chosen, Then they get the height under the title and the slides go to the upper edge, at once where nothing is to move', () => {
  const { row, tab, style } = page()
  showNotes(row, true)
  expect(tab()).toBe('scroll')
  expect(style.get('--above-notes')).toBe('444px')
  expect(scrollBy).toHaveBeenLastCalledWith({ top: 148, behavior: 'smooth' })
  isCalm = true
  showNotes(row, true)
  expect(scrollBy).toHaveBeenLastCalledWith({ top: 148, behavior: 'auto' })
  showNotes(row, false)
  expect(tab()).toBeNull()
  expect(scrollBy).toHaveBeenCalledTimes(2)
})

test.each([
  ['notes that are all in the window', { above: 300, notes: 60 }, false],
  ['slides that are at the upper edge already', { slides: 0 }, false],
  ['slides that are partly over it', { slides: -90, notes: 60 }, true],
])(
  'F48-AC159: Given %s, When the notes are chosen, Then the page moves only as far as the slides need it',
  (_, given, moves) => {
    showNotes(page(given).row, true)
    expect(scrollBy).toHaveBeenCalledTimes(moves ? 1 : 0)
  },
)

test.each([
  ['the first is below the window', {}, 1],
  ['some of them are in sight', { slides: 60 }, 0],
  ['none would be in sight either', { above: 530 }, 0],
])(
  'F48-AC159: Given a phone too low to read notes under its slides, When they are chosen and %s, Then the slides go to the upper edge only if that shows one, and never by themselves',
  (_, given, times) => {
    const { row, tab } = page({ slides: 132, above: 435, notes: 500, ...given })
    connectNotesTab(row, deaf())
    Object.assign(window, { innerHeight: 553 })
    showNotes(row, true)
    expect(tab()).toBe('')
    expect(scrollBy).toHaveBeenCalledTimes(times)
    // The bars of the browser come and go as one reads.
    window.dispatchEvent(new Event('resize'))
    expect(scrollBy).toHaveBeenCalledTimes(times)
  },
)

test('F48-AC159: Given a phone held sideways, When the notes are chosen, Then they go on down the page, and once it is turned they have a height of their own with the slides in sight', () => {
  const { row, tab, now } = page({ above: 640 })
  const disconnect = connectNotesTab(row, deaf())
  Object.assign(window, { innerHeight: 390 })
  showNotes(row, true)
  expect(tab()).toBe('')
  expect(scrollBy).not.toHaveBeenCalled()
  // One has read on down the page.
  Object.assign(now, { slides: -500 })
  Object.assign(window, { innerHeight: 844 })
  window.dispatchEvent(new Event('resize'))
  expect(tab()).toBe('scroll')
  expect(scrollBy).not.toHaveBeenCalled()
  disconnect()
  Object.assign(window, { innerHeight: 390 })
  window.dispatchEvent(new Event('resize'))
  expect(tab()).toBe('scroll')
  expect(observing.disconnect).toHaveBeenCalledOnce()
})

test('F48-AC159: Given notes under a title, When that comes in another language with one more line, or the window is a little higher, Then they get what is left, and the page stays where it is', () => {
  const { row, style, now } = page({ slides: -20 })
  connectNotesTab(row, deaf())
  titled()
  expect(style.size).toBe(0)
  showNotes(row, true)
  expect(scrollBy).toHaveBeenCalledOnce()
  now.above += 30
  titled()
  expect(style.get('--above-notes')).toBe('474px')
  Object.assign(window, { innerHeight: 720 })
  window.dispatchEvent(new Event('resize'))
  expect(scrollBy).toHaveBeenCalledOnce()
})

test('F48-AC159: Given a tablet with the notes chosen, When it is turned to where they are beside the slides, and back, Then the slides are in sight with them again', () => {
  const { row, tab, now } = page({ slides: 0 })
  connectNotesTab(row, deaf())
  showNotes(row, true)
  Object.assign(now, { isWide: true })
  window.dispatchEvent(new Event('resize'))
  expect(scrollBy).not.toHaveBeenCalled()
  Object.assign(now, { isWide: false, slides: -300, lowest: -20 })
  window.dispatchEvent(new Event('resize'))
  expect(tab()).toBe('scroll')
  expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
    top: -20,
    behavior: 'auto',
  })
})

test('F48-AC157: Given a wide screen, When a note is stuck, Then the page is not moved, and nothing is measured where no tab is chosen', () => {
  const { row, tab, style } = page({ isWide: true })
  connectNotesTab(row, deaf())
  window.dispatchEvent(new Event('resize'))
  expect(tab()).toBeNull()
  showNotes(row, true)
  window.dispatchEvent(new Event('resize'))
  expect(tab()).toBe('')
  expect(style.size).toBe(0)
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

test('F48-AC155: Given one short note on its tab, all of it in the window, When more are stuck and it is cut, Then the slides go to the upper edge for them', async () => {
  const { row, viewer, now } = page({ above: 300, notes: 60 })
  connectNotesTab(row, deaf())
  showNotes(row, true)
  expect(scrollBy).not.toHaveBeenCalled()
  viewer.dispatchEvent(new Event('viewer-note-stuck'))
  // It is drawn meanwhile.
  now.notes = 400
  await Promise.resolve()
  expect(scrollBy).toHaveBeenCalledOnce()
})
