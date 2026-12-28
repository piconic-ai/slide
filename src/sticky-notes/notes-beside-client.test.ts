import { afterEach, expect, test, vi } from 'vitest'
import { framePageNavigation } from '../share/frame-page-navigation-client'
import { moveSlides } from '../share/slide-room-client'
import { connectNotes, showPlace, type NoteAsked } from './notes-beside-client'
import type { ViewerNote } from './viewer-list'
import { watchPageInView, watchViewerNotes } from './viewer-notes-client'

vi.mock('../share/frame-page-navigation-client')
vi.mock('../share/slide-room-client')
vi.mock('./viewer-notes-client')
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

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
    said: vi.fn(),
  }
  const deletes = { subscribe: vi.fn(), isRemoved: vi.fn(), remove: vi.fn() }
  let isWriting = false
  const slidePage = { hasAttribute: () => isWriting }
  const list = {
    closest: (selector: string) =>
      selector === '.viewer' ? viewer : slidePage,
  }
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
  }
}

test('F48-AC112, F48-AC114: Given slides that turn their pages here, When their notes are shown, Then the page in view is followed, a note leads to its page, and all of it ends with the page', () => {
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
  expect(stop.mock.calls.flat()).toEqual(['notes', 'page', 'frame'])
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
    expect(stop.mock.calls.flat()).toEqual(['notes'])
  },
)

test('Given notes that stand on no page of slides, When they are connected, Then nothing is watched', () => {
  const list = { closest: () => null } as unknown as HTMLElement
  const show = {
    notes: vi.fn(),
    view: vi.fn(),
    writing: vi.fn(),
    said: vi.fn(),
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

test('F48-AC137: Given the sheet, When it comes out and goes away, Then the notes hear of it, until the page ends', () => {
  const { connection, show, write } = connect('/@owner/talk')
  write(true)
  write(false)
  connection.dispose()
  write(true)
  expect(show.writing.mock.calls).toEqual([[true], [false]])
})

test('F48-AC111: Given a page that has a note, When the sheet asks for it, Then it gets that one, and none that is not there or once the page has ended', () => {
  const { connection, viewer } = connect('/@owner/talk')
  const ask = (id: string) => {
    const detail: NoteAsked = { id }
    viewer.dispatchEvent(new CustomEvent('sticky-note-ask', { detail }))
    return detail.note
  }
  expect(ask(note.id)).toBe(note)
  expect(ask('other')).toBeUndefined()
  connection.dispose()
  expect(ask(note.id)).toBeUndefined()
})

const shown = 'https://slide.example/@owner/talk'
test.each([
  ['on slides that do not say how many pages they have', null, '9'],
  ['past the end of slides', 5, '5'],
])(
  'F48-AC118: Given a note %s, When it is copied, Then its source is named with the page it is shown on, and that is said for a while',
  async (_, total, page) => {
    const { connection, show } = connect('/@owner/talk')
    vi.mocked(watchPageInView).mock.lastCall![2]({ page: 1, total })
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    connection.act('copy', 'a')
    await vi.advanceTimersByTimeAsync(0)
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `Memo\n— Talk ${page} ページ ${shown}/${page}`,
    )
    expect(show.said).toHaveBeenLastCalledWith({ id: 'a', what: 'copied' })
    vi.advanceTimersByTime(5000)
    expect(show.said).toHaveBeenLastCalledWith(null)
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

test('F48-AC116, F48-AC119: Given a note, When it is to be edited, and when it is deleted, Then the page is asked for the one, and the other can be undone, with the focus on what is left', () => {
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
