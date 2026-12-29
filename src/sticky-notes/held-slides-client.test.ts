import { afterEach, expect, test, vi } from 'vitest'
import { heldSlides, movePage, type Change } from './held-slides-client'

afterEach(() => vi.unstubAllGlobals())

function layout({
  scrollY = 0,
  bottom = 1200,
  /** What the stylesheet says of the page: whether it holds the slides there. */
  isHolding = true,
  /** Not while they fill the window. */
  isFull = false,
  hasStage = true,
  hasRow = true,
  writing = false,
  reduced = false,
} = {}) {
  const scrollTo = vi.fn()
  vi.stubGlobal('window', { scrollY, innerHeight: 600, scrollTo })
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  const part = (start: number, end: number) => ({
    getBoundingClientRect: () => ({
      top: start - scrollY,
      bottom: end - scrollY,
    }),
  })
  // The author occupies the first 80px of the page, which starts at 20px.
  const stageTop = () =>
    isHolding && !isFull ? Math.max(0, 100 - scrollY) : 100 - scrollY
  const stage = {
    getBoundingClientRect: () => ({
      top: stageTop(),
      bottom: stageTop() + 200,
    }),
  }
  const row = {
    getBoundingClientRect: () => ({
      top: stageTop() + 200,
      bottom: stageTop() + 240,
    }),
  }
  const parts: Record<string, object | null> = {
    '.stage': hasStage ? stage : null,
    '.viewer-nav': hasRow ? row : null,
    '.notes-tabs': part(400, 440),
  }
  const page = {
    ...part(20, bottom),
    querySelector: (name: string) => parts[name] ?? null,
    hasAttribute: (name: string) => name === 'data-writing' && writing,
  } as unknown as Element
  vi.stubGlobal('getComputedStyle', () => ({
    gridTemplateRows: '80px 200px 40px',
    getPropertyValue: (name: string) =>
      name === '--held' && isHolding ? '1' : '',
  }))
  const list = part(440, bottom) as Element
  const move = (change: Change, ...starts: number[]) => {
    const notes = starts.map((start) => part(start, start + 60) as Element)
    movePage(page, list, [notes[0], notes.at(-1)], change)
  }
  return { page, move, scrollTo }
}

test.each([
  ['all notes fit', 600, 0, [], null],
  ['the last note, of this page, ends with the window', 600, 0, [540], null],
  ['some do not, however few', 650, 0, [], 160],
  ['the tabs are behind the slides', 1200, 350, [], 160],
  ['the current notes are further down', 1200, 0, [800, 870], 342],
  ['only the tabs are where they go to', 1200, 160, [800, 870], 342],
])(
  'F48-AC162: Given %s, When notes open, Then the page moves only as far as needed to show them',
  (_, bottom, scrollY, notes, top) => {
    const { move, scrollTo } = layout({ bottom, scrollY })
    move('opened', ...notes)
    if (top === null) expect(scrollTo).not.toHaveBeenCalled()
    else
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
        top,
        behavior: 'smooth',
      })
  },
)

test.each([
  [
    'the notes are visible, and the page maybe on its way to others',
    300,
    false,
    600,
    300,
  ],
  ['the notes are below the window', 300, false, 900, 372],
  ['the notes are under the slides', 300, false, 480, 228],
  ['the reader is writing', 300, true, 900, null],
])(
  'F48-AC162: Given %s, When the reader turns a page, Then the page follows hidden notes only while reading at the edge',
  (_, scrollY, writing, start, top) => {
    const { move, scrollTo } = layout({ scrollY, writing })
    move('turned', start)
    if (top === null) expect(scrollTo).not.toHaveBeenCalled()
    else
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
        top,
        behavior: 'smooth',
      })
  },
)

test('F48-AC162: Given a page that may be on its way to other notes, with slides not at the upper edge yet, When the reader turns them, Then it stops where it is', () => {
  const { move, scrollTo } = layout({ scrollY: 50 })
  move('turned', 900)
  // Sent from a pixel off, or Firefox would go on with the move.
  expect(scrollTo.mock.calls).toEqual(
    [49, 50].map((top) => [{ top, behavior: 'instant' }]),
  )
})

test.each([
  ['the author is visible', 50, false, false, 'smooth'],
  ['the writing flag remains', 300, true, false, 'smooth'],
  ['motion is reduced', 300, false, true, 'auto'],
])(
  'F48-AC155: Given %s, When a note is stuck, Then the page brings it into view',
  (_, scrollY, writing, reduced, behavior) => {
    const { move, scrollTo } = layout({ scrollY, writing, reduced })
    move('stuck', 900)
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 372, behavior })
  },
)

test.each(['resized', 'other'] as const)(
  'F48-AC162: Given slides at the edge, When the change is %s, Then the page stays put',
  (change) => {
    const { move, scrollTo } = layout({ scrollY: 300 })
    move(change, 900)
    expect(scrollTo).not.toHaveBeenCalled()
  },
)

test.each([
  ['a stylesheet that does not hold the slides', { isHolding: false }],
  ['no stage', { hasStage: false }],
])(
  'F48-AC162: Given %s, When notes open, Then no slides are held and the page stays put',
  (_, given) => {
    const { page, move, scrollTo } = layout(given)
    expect(heldSlides(page)).toBeNull()
    move('opened', 900)
    expect(scrollTo).not.toHaveBeenCalled()
  },
)

test('F48-AC162: Given slides without a page row, When notes open, Then the tabs sit directly below the slides', () => {
  const { move, scrollTo } = layout({ hasRow: false })
  move('opened')
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
    top: 200,
    behavior: 'smooth',
  })
})

test('F48-AC162, F48-AC160: Given slides that fill the window over their notes, When they are turned, Then the page moves under them to the notes one comes back to', () => {
  const { move, scrollTo } = layout({ scrollY: 300, isFull: true })
  move('turned', 900)
  expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
    top: 372,
    behavior: 'smooth',
  })
})
