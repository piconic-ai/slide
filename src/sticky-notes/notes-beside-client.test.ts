import { afterEach, expect, test, vi } from 'vitest'
import { framePageNavigation } from '../share/frame-page-navigation-client'
import { moveSlides } from '../share/slide-room-client'
import {
  bringIntoView,
  connectNotes,
  showPlace,
  type NoteAsked,
} from './notes-beside-client'
import { heldSlides, movePage } from './held-slides-client'
import { say } from './note-said-client'
import type { ViewerNote } from './viewer-list'
import { watchPageInView, watchViewerNotes } from './viewer-notes-client'

vi.mock('../share/frame-page-navigation-client')
vi.mock('../share/slide-room-client')
vi.mock('./held-slides-client')
vi.mock('./note-said-client')
vi.mock('./viewer-notes-client')
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

/** Notes of 60px, 10px apart, in a place of 200px. */
function listOf(notes: number, here: number[], scrollTop = 0, stuck?: number) {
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
    closest: () => null,
    querySelectorAll: (selector: string) => {
      if (selector === '[data-new]' && stuck !== undefined) return [all[stuck]]
      return selector === '[data-here="page"]' ? here.map((n) => all[n]) : []
    },
    scrollTop,
    clientHeight: 200,
    scrollHeight: notes * 70 - 10,
    scrollTo,
  }
  bringIntoView(
    list as unknown as HTMLElement,
    stuck === undefined ? 'turned' : 'stuck',
  )
  return scrollTo.mock.calls[0]?.[0].top
}

test('F48-AC155: Given a note written before turning the page, When it is stuck, Then the list scrolls to it instead of the visible page’s note', () => {
  expect(listOf(10, [1], 0, 5)).toBe(222)
})

test.each([
  ['they are seen already', 10, [1], 0, 0],
  ['they are further down', 10, [4, 5], 0, 222],
  ['they are further up', 10, [1], 400, 58],
  ['they do not fit, so from the first on', 10, [2, 3, 4, 5], 0, 128],
  ['none is on the page in view', 10, [], 0, undefined],
  ['all of them fit in their place', 2, [1], 0, undefined],
])(
  'F48-AC160: Given notes of the page in view, When %s, Then the place is scrolled as far as that needs',
  (_, notes, here, from, top) => {
    expect(listOf(notes, here, from)).toBe(top)
  },
)

test.each([
  ['opened', false, 'auto'],
  ['resized', false, 'auto'],
  ['turned', false, 'smooth'],
  ['stuck', false, 'smooth'],
  ['other', false, 'smooth'],
  ['turned', true, 'auto'],
] as const)(
  'F48-AC160: Given a %s change and reduced motion set to %s, When a note is out of view, Then the list uses %s scrolling',
  (change, matches, behavior) => {
    const { list } = connect('/@owner/talk')
    vi.stubGlobal('matchMedia', () => ({ matches }))
    bringIntoView(list as unknown as HTMLElement, change)
    expect(list.scrollTo).toHaveBeenCalledExactlyOnceWith({
      top: 172,
      behavior,
    })
  },
)

test('F48-AC112, F48-AC137: Given the first note or the last, When it comes or goes, Then the page makes room or takes it back, and nothing moves where all is as it was', () => {
  let isOut = false
  const page = {
    hasAttribute: () => isOut,
    toggleAttribute: (_: string, next: boolean) => (isOut = next),
  }
  const list = {
    closest: (selector: string) => (selector === '.slide-page' ? page : null),
  } as unknown as HTMLElement
  const moves: [boolean, unknown][] = []
  vi.mocked(moveSlides).mockImplementation((_, change, brought) => {
    change()
    moves.push([isOut, brought])
  })
  for (const next of [false, true, true, false]) showPlace(list, next)
  expect(moves).toEqual([
    [true, list],
    [false, null],
  ])
})

const note: ViewerNote = {
  id: 'a',
  page: 9,
  marked: false,
  note: 'Memo',
  createdAt: 1,
}

function connect(
  slide: string | null,
  { hasFrame = true, externalKey = undefined as string | undefined } = {},
) {
  vi.useFakeTimers()
  const stop = vi.fn()
  vi.mocked(watchViewerNotes).mockReturnValue({
    find: (id: string) => (id === note.id ? note : undefined),
    on: (page) => (page === note.page ? note : undefined),
    mark: vi.fn(),
    settleMark: vi.fn(),
    dispose: () => stop('notes'),
  })
  vi.mocked(watchPageInView).mockReturnValue(() => stop('page'))
  const open = vi.fn(() => true)
  vi.mocked(framePageNavigation).mockReturnValue({
    open,
    dispose: () => stop('frame'),
  })
  const button = { focus: vi.fn() }
  const viewer = Object.assign(new EventTarget(), {
    querySelector: (selector: string) =>
      selector === '.sticky-trigger' ? button : hasFrame ? {} : null,
  })
  const show = {
    notes: vi.fn(),
    view: vi.fn(),
    writing: vi.fn(),
    stuck: vi.fn(),
  }
  const deletes = { subscribe: vi.fn(), isRemoved: vi.fn(), remove: vi.fn() }
  let isWriting = false
  const target = { offsetTop: 300, offsetHeight: 60 }
  const slidePage = { hasAttribute: () => isWriting }
  const list = {
    closest: (selector: string) =>
      selector === '.viewer' ? viewer : slidePage,
    querySelectorAll: (selector: string) =>
      selector === '[data-here="page"]' ? [target] : [],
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
  vi.stubGlobal('location', { origin: 'https://slide.example' })
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
  const connection = connectNotes(
    list as unknown as HTMLElement,
    {
      lang: 'ja',
      title: 'Talk',
      slide,
      page: 3,
      first: [],
      endpoint: '/notes',
      externalKey,
    },
    deletes,
    show,
  )!
  const write = (next: boolean) => {
    isWriting = next
    viewer.dispatchEvent(new Event('viewer-writing-changed'))
  }
  return {
    connection,
    write,
    viewer,
    button,
    deletes,
    show,
    open,
    stop,
    list,
    slidePage,
    target,
    resize: (height: number) => {
      list.clientHeight = height
      resized()
    },
  }
}

test('F48-AC112, F48-AC160: Given slides that turn their pages here, When their notes are shown, Then the page in view is followed, a note leads to its page, and all of it ends with the page', () => {
  const { connection, viewer, deletes, show, open, stop } =
    connect('/@owner/talk')
  expect(watchViewerNotes).toHaveBeenCalledExactlyOnceWith({
    viewer,
    endpoint: '/notes',
    externalKey: undefined,
    first: [],
    deletes,
    show: show.notes,
  })
  const [followed, page, told] = vi.mocked(watchPageInView).mock.lastCall!
  expect([followed, page]).toEqual([viewer, 3])
  told({ page: 4, total: 5 })
  expect(show.view).toHaveBeenCalledExactlyOnceWith({ page: 4, total: 5 })
  connection.go(5)
  expect(open).toHaveBeenCalledExactlyOnceWith(5, true)
  connection.dispose()
  expect(stop.mock.calls.flat()).toEqual(['size', 'notes', 'page', 'frame'])
})

test.each([
  ['of another site', null, true],
  ['that cannot be shown', '/@owner/talk', false],
])(
  'F48-AC105: Given slides %s, When their notes are shown, Then no page is followed, and there is none to go to',
  (_, slide, hasFrame) => {
    const { connection, stop } = connect(slide, { hasFrame })
    expect(watchPageInView).not.toHaveBeenCalled()
    expect(connection.go(5)).toBeUndefined()
    connection.dispose()
    expect(stop.mock.calls.flat()).toEqual(['size', 'notes'])
  },
)

test('F48-AC155: Given a connected list, When a note is stuck, Then its id reaches the list only until disposal', () => {
  const { viewer, connection, show } = connect('/@owner/talk')
  viewer.dispatchEvent(new CustomEvent('viewer-note-stuck', { detail: 'a' }))
  expect(show.stuck).toHaveBeenCalledExactlyOnceWith('a')
  connection.dispose()
  viewer.dispatchEvent(new CustomEvent('viewer-note-stuck', { detail: 'b' }))
  expect(show.stuck).toHaveBeenCalledTimes(1)
})

test('Given notes that stand on no page of slides, When they are connected, Then nothing is watched', () => {
  const list = { closest: () => null } as unknown as HTMLElement
  const show = {
    notes: vi.fn(),
    view: vi.fn(),
    writing: vi.fn(),
    stuck: vi.fn(),
  }
  const deletes = { subscribe: vi.fn(), isRemoved: vi.fn(), remove: vi.fn() }
  const notes = {
    lang: 'en',
    title: 'Talk',
    slide: null,
    page: null,
    first: [],
    endpoint: '/notes',
  } as const
  expect(connectNotes(list, notes, deletes, show)).toBeNull()
  expect(watchViewerNotes).not.toHaveBeenCalled()
})

test('F48-AC160: Given a hidden list, When it opens and then grows, Then it scrolls immediately only at visible sizes', () => {
  const { list, resize } = connect('/@owner/talk')
  resize(0)
  expect(list.scrollTo).not.toHaveBeenCalled()
  resize(200)
  resize(250)
  expect(list.scrollTo.mock.calls).toEqual([
    [{ top: 172, behavior: 'auto' }],
    [{ top: 122, behavior: 'auto' }],
  ])
})

test('F48-AC162: Given held slides, When notes open, resize and reopen, Then the page follows the current note and the list never scrolls', () => {
  vi.mocked(heldSlides).mockReturnValue({ top: -50, under: 240 })
  const { list, slidePage, target, resize } = connect('/@owner/talk')
  resize(0)
  expect(movePage).not.toHaveBeenCalled()
  resize(200)
  resize(250)
  resize(0)
  resize(200)
  expect(vi.mocked(movePage).mock.calls).toEqual([
    [slidePage, list, [target, target], 'opened'],
    [slidePage, list, [target, target], 'resized'],
    [slidePage, list, [target, target], 'opened'],
  ])
  expect(list.scrollTo).not.toHaveBeenCalled()
})

test('F48-AC137: Given the sheet, When it comes out and goes away, Then the notes hear of it, until the page ends', () => {
  const { connection, show, write } = connect('/@owner/talk')
  write(true)
  write(false)
  connection.dispose()
  write(true)
  expect(show.writing.mock.calls).toEqual([[true], [false]])
})

test('Given a page that has a note, When the sheet asks for it, Then it gets that one, and none for another page or once the page has ended', () => {
  const { connection, viewer } = connect('/@owner/talk')
  const ask = (page: number | null) => {
    const detail: NoteAsked = { page }
    viewer.dispatchEvent(new CustomEvent('sticky-note-ask', { detail }))
    return detail.note
  }
  expect(ask(9)).toBe(note)
  expect(ask(8)).toBeUndefined()
  connection.dispose()
  expect(ask(9)).toBeUndefined()
})

const shown = 'https://slide.example/@owner/talk'
test.each([
  ['on slides that do not say how many pages they have', null, '9'],
  ['past the end of slides', 5, '5'],
])(
  'F48-AC118: Given a note %s, When it is copied, Then its source is named with the page it is shown on, and that is said',
  async (_, total, page) => {
    const { connection } = connect('/@owner/talk')
    vi.mocked(watchPageInView).mock.lastCall![2]({ page: 1, total })
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    connection.act('copy', 'a')
    await vi.advanceTimersByTimeAsync(0)
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `Memo\n— Talk ${page} ページ ${shown}/${page}`,
    )
    expect(vi.mocked(say).mock.calls).toEqual([[null], ['copied']])
  },
)

test('F48-AC118: Given a note on slides of another site, When it is copied, Then its source is their address', async () => {
  const externalKey = 'https://slides.example/talk'
  const { connection } = connect(null, { externalKey })
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  connection.act('copy', 'a')
  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining(externalKey),
  )
})

test('F48-AC116, F48-AC156: Given a note, When it is to be edited, and when it is deleted, Then the page is asked for the one, and the other can be undone, with the focus on what is left', () => {
  const { connection, viewer, button, deletes } = connect('/@owner/talk')
  const asked = vi.fn()
  viewer.addEventListener('sticky-note-edit', (event) =>
    asked((event as CustomEvent).detail),
  )
  connection.act('edit', 'a')
  expect(asked).toHaveBeenCalledExactlyOnceWith(note)
  connection.act('remove', 'a')
  expect(deletes.remove).toHaveBeenCalledExactlyOnceWith({ id: 'a', page: 9 })
  expect(button.focus).toHaveBeenCalledOnce()
})
