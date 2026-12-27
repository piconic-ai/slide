import { afterEach, expect, test, vi } from 'vitest'
import { framePageNavigation } from '../share/frame-page-navigation-client'
import { bringIntoView, connectNotes, showPlace } from './notes-beside-client'
import { watchPageInView, watchViewerNotes } from './viewer-notes-client'

vi.mock('../share/frame-page-navigation-client')
vi.mock('./viewer-notes-client')
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

/** Notes of 60px, 10px apart, in a place of 200px. */
function listOf(notes: number, here: number[], scrollTop = 0) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false })),
  )
  const all = Array.from({ length: notes }, (_, n) => ({
    offsetTop: n * 70,
    offsetHeight: 60,
  }))
  const scrollTo = vi.fn()
  const list = {
    querySelectorAll: (selector: string) =>
      selector === '[data-here="page"]' ? here.map((n) => all[n]) : [],
    scrollTop,
    clientHeight: 200,
    scrollHeight: notes * 70 - 10,
    scrollTo,
  }
  bringIntoView(list as unknown as HTMLElement, false)
  return scrollTo.mock.calls[0]?.[0].top
}

test.each([
  ['they are seen already', 10, [1], 0, 0],
  ['they are further down', 10, [4, 5], 0, 222],
  ['they are further up', 10, [1], 400, 58],
  ['they do not fit, so from the first on', 10, [2, 3, 4, 5], 0, 128],
  ['none is on the page in view', 10, [], 0, undefined],
  ['all of them fit in their place', 2, [1], 0, undefined],
])(
  'F48-AC114: Given notes of the page in view, When %s, Then the place is scrolled as far as that needs',
  (_, notes, here, from, top) => {
    expect(listOf(notes, here, from)).toBe(top)
  },
)

test('F48-AC114: Given a page that opens, or a device that shows no motion, When the notes are scrolled, Then they are there at once', () => {
  const scrollTo = vi.fn()
  const note = { offsetTop: 500, offsetHeight: 60 }
  const list = {
    querySelectorAll: () => [note],
    scrollTop: 0,
    clientHeight: 200,
    scrollHeight: 900,
    scrollTo,
  } as unknown as HTMLElement
  for (const [matches, isOpening] of [
    [false, false],
    [false, true],
    [true, false],
  ] as const) {
    vi.stubGlobal('matchMedia', () => ({ matches }))
    bringIntoView(list, isOpening)
  }
  expect(scrollTo.mock.calls.map(([to]) => to.behavior)).toEqual([
    'smooth',
    'auto',
    'auto',
  ])
})

test('F48-AC112: Given the first note or the last, When it comes or goes, Then the page makes room or takes it back', () => {
  const toggleAttribute = vi.fn()
  const list = {
    closest: (selector: string) =>
      selector === '.slide-page' ? { toggleAttribute } : null,
  } as unknown as HTMLElement
  showPlace(list, true)
  showPlace(list, false)
  expect(toggleAttribute.mock.calls).toEqual([
    ['data-notes', true],
    ['data-notes', false],
  ])
})

function connect(slide: string | null, hasFrame: boolean) {
  const stop = vi.fn()
  vi.mocked(watchViewerNotes).mockReturnValue(() => stop('notes'))
  vi.mocked(watchPageInView).mockReturnValue(() => stop('page'))
  const open = vi.fn(() => true)
  vi.mocked(framePageNavigation).mockReturnValue({
    open,
    dispose: () => stop('frame'),
  })
  const frame = {}
  let isOpen = false
  const viewer = Object.assign(new EventTarget(), {
    querySelector: () => (hasFrame ? frame : null),
    hasAttribute: () => isOpen,
  })
  const show = { notes: vi.fn(), view: vi.fn(), card: vi.fn() }
  const deletes = { subscribe: vi.fn(), isRemoved: vi.fn() }
  const list = {
    closest: () => viewer,
    querySelectorAll: () => [{ offsetTop: 300, offsetHeight: 60 }],
    scrollTop: 0,
    clientHeight: 200,
    scrollHeight: 900,
    scrollTo: vi.fn(),
  }
  let resized = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = () => stop('size')
      constructor(callback: () => void) {
        resized = callback
      }
    },
  )
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const connection = connectNotes(
    list as unknown as HTMLElement,
    { slide, page: 3, first: [], endpoint: '/notes' },
    deletes,
    show,
  )!
  const card = (next: boolean) => {
    isOpen = next
    viewer.dispatchEvent(new Event('viewer-end-card-changed'))
  }
  return {
    connection,
    viewer,
    deletes,
    show,
    open,
    stop,
    card,
    list,
    resized: () => resized(),
  }
}

test('F48-AC112, F48-AC114: Given slides that turn their pages here, When their notes are shown, Then the page in view is followed, a note leads to its page, and all of it ends with the page', () => {
  const { connection, viewer, deletes, show, open, stop } = connect(
    '/@owner/talk',
    true,
  )
  expect(watchViewerNotes).toHaveBeenCalledExactlyOnceWith({
    viewer,
    endpoint: '/notes',
    first: [],
    deletes,
    show: show.notes,
  })
  expect(watchPageInView).toHaveBeenCalledExactlyOnceWith(viewer, 3, show.view)
  connection.go(5)
  expect(open).toHaveBeenCalledExactlyOnceWith(5, true)
  connection.dispose()
  expect(stop.mock.calls.flat()).toEqual(['size', 'notes', 'page', 'frame'])
})

test('F48-AC114: Given a page that gets another size, When its notes stand elsewhere then, Then those of the page in view are there at once', () => {
  const { list, resized } = connect('/@owner/talk', true)
  resized()
  expect(list.scrollTo).toHaveBeenCalledExactlyOnceWith({
    top: 172,
    behavior: 'auto',
  })
})

test('F48-AC136: Given the card of the last page, When it opens and closes, Then the notes hear of it, until the page ends', () => {
  const { connection, show, card } = connect('/@owner/talk', true)
  card(true)
  card(false)
  connection.dispose()
  card(true)
  expect(show.card.mock.calls).toEqual([[false], [true], [false]])
})

test.each([
  ['of another site', null, true],
  ['that cannot be shown', '/@owner/talk', false],
])(
  'F48-AC105: Given slides %s, When their notes are shown, Then no page is followed, and there is none to go to',
  (_, slide, hasFrame) => {
    const { connection, stop } = connect(slide, hasFrame)
    expect(watchPageInView).not.toHaveBeenCalled()
    expect(connection.go(5)).toBeUndefined()
    connection.dispose()
    expect(stop.mock.calls.flat()).toEqual(['size', 'notes'])
  },
)

test('Given notes that stand on no page of slides, When they are connected, Then nothing is watched', () => {
  const list = { closest: () => null } as unknown as HTMLElement
  const show = { notes: vi.fn(), view: vi.fn(), card: vi.fn() }
  const deletes = { subscribe: vi.fn(), isRemoved: vi.fn() }
  const notes = { slide: null, page: null, first: [], endpoint: '/notes' }
  expect(connectNotes(list, notes, deletes, show)).toBeNull()
  expect(watchViewerNotes).not.toHaveBeenCalled()
})
