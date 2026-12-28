import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { OpenSheet } from './note-sheet-controller'
import type { NoteAsked } from './notes-beside-client'
import {
  comesBackToWrite,
  dropNote,
  givesUp,
  keepNote,
  makeRoomForKeys,
  noteNow,
  noteThere,
  saveSheet,
  sends,
  tellGone,
  tellNote,
  tellWriting,
} from './note-sheet-client'

const kept = {
  id: 'a',
  kind: 'deck',
  page: 3,
  note: 'Memo',
  color: 'yellow',
  marked: false,
  createdAt: 1,
  updatedAt: 2,
}
const answering = (answer: () => Response | Promise<Response>) => {
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => answer())
  vi.stubGlobal('fetch', fetched)
  return fetched
}
let isFinger = false
let isOver = false
beforeEach(() => {
  isFinger = isOver = false
  vi.stubGlobal('matchMedia', () => ({ matches: isFinger }))
  vi.stubGlobal('document', { querySelector: () => (isOver ? {} : null) })
})
afterEach(() => vi.unstubAllGlobals())

test.each([
  [
    'a page of slides',
    {},
    { kind: 'new', page: 3 },
    ['POST', '/notes', { note: 'Memo', page: 3 }],
  ],
  [
    'slides of another site',
    { externalKey: 'https://slides.example/talk' },
    { kind: 'new', page: null },
    ['POST', '/notes', { note: 'Memo', key: 'https://slides.example/talk' }],
  ],
  [
    'a note that is there',
    {},
    { kind: 'edit', page: 3, id: 'a b', was: 'Other' },
    ['PATCH', '/api/sticky-notes/a%20b', { note: 'Memo', was: 'Other' }],
  ],
] as const)(
  'F48-AC105, F48-AC108, F48-AC117: Given %s, When the sheet is kept, Then the memo goes there, and the note comes back',
  async (_, more, sheet, [method, url, body]) => {
    const external = 'externalKey' in more
    const { page, ...pageless } = kept
    const fetched = answering(() =>
      Response.json({
        note: external ? { ...pageless, kind: 'external' } : kept,
      }),
    )
    const result = await saveSheet(
      { endpoint: '/notes', ...more },
      sheet,
      'Memo',
    )
    expect(result).toMatchObject({
      kind: 'saved',
      note: { id: 'a', note: 'Memo', page: external ? null : page },
    })
    const [asked, init] = fetched.mock.lastCall!
    expect([init.method, asked, JSON.parse(String(init.body))]).toEqual([
      method,
      url,
      body,
    ])
  },
)

test.each([
  ['nobody is signed in', 401, 'login', 'login'],
  ['the account may not', 403, 'forbidden', 'forbidden'],
  ['it is not there', 404, 'failed', 'gone'],
  ['the service is down', 503, 'failed', 'failed'],
])(
  'F48-AC108: Given that %s, When a new note or an edited one is kept, Then the sheet is told',
  async (_, status, whenNew, whenEdited) => {
    answering(() => new Response(null, { status }))
    const save = (sheet: Parameters<typeof saveSheet>[1]) =>
      saveSheet({ endpoint: '/notes' }, sheet, 'Memo')
    expect(await save({ kind: 'new', page: 1 })).toEqual({ kind: whenNew })
    expect(await save({ kind: 'edit', page: 1, id: 'a', was: '' })).toEqual({
      kind: whenEdited,
    })
  },
)

const NEW = { kind: 'new', page: 3 } as const
const sent = (fetched: ReturnType<typeof answering>) =>
  fetched.mock.calls.map(([url, init]) => [
    init.method,
    url,
    JSON.parse(String(init.body)),
  ])
/** Keeps memos where some notes may be on their way out. */
function keeper() {
  const deletes = { pendingOnPage: vi.fn(), commitNow: vi.fn() }
  const keep = (sheet: OpenSheet, text = 'Memo') =>
    keepNote({ endpoint: '/notes' }, deletes, sheet, text)
  return { deletes, keep }
}

test('Given a page with a note, When the sheet and the card ask for it, Then they get the one of the page, or their own as it is by now', () => {
  const viewer = new EventTarget()
  const note = { id: 'old', page: 3, note: 'Memo', marked: true, createdAt: 1 }
  viewer.addEventListener('sticky-note-ask', (event) => {
    const { detail } = event as CustomEvent<NoteAsked>
    if ('id' in detail ? detail.id === 'old' : detail.page === 3)
      detail.note = note
  })
  expect(noteThere(viewer, 3)).toBe(note)
  expect(noteThere(viewer, 4)).toBeUndefined()
  expect(noteThere(null, 3)).toBeUndefined()
  expect(noteNow(viewer, 'old')).toBe(note)
  expect(noteNow(viewer, 'other')).toBeUndefined()
})

test('F48-AC140: Given a service that has another memo, When a new one or a changed one is to be kept, Then that comes back, and nothing is sent again', async () => {
  const fetched = answering(() =>
    Response.json({ note: kept }, { status: 409 }),
  )
  const { keep } = keeper()
  for (const sheet of [
    NEW,
    { kind: 'edit', page: 3, id: 'old', was: 'Of before' },
  ] as const)
    expect(await keep(sheet, 'Mine')).toMatchObject({
      kind: 'there',
      note: { id: 'a', note: 'Memo' },
    })
  expect(sent(fetched)).toEqual([
    ['POST', '/notes', { note: 'Mine', page: 3 }],
    ['PATCH', '/api/sticky-notes/old', { note: 'Mine', was: 'Of before' }],
  ])
})

test('F48-AC140: Given memos that were kept and whose answers were lost, When one writes on and sends it, Then it goes on in that note, but not with another sheet', async () => {
  const { keep } = keeper()
  let there = 'A'
  const conflict = () =>
    Response.json({ note: { ...kept, note: there } }, { status: 409 })
  const lost = () => Promise.reject(new TypeError('offline'))
  answering(lost)
  expect(await keep(NEW, 'A')).toEqual({ kind: 'failed' })

  // The note is there, and so is what is written on it next. Neither is told.
  let fetched = answering(() =>
    fetched.mock.calls.length === 1 ? conflict() : lost(),
  )
  expect(await keep(NEW, 'AB')).toEqual({ kind: 'failed' })
  expect(sent(fetched)).toEqual([
    ['POST', '/notes', { note: 'AB', page: 3 }],
    ['PATCH', '/api/sticky-notes/a', { note: 'AB', was: 'A' }],
  ])
  there = 'AB'

  fetched = answering(conflict)
  // Another page, and another sheet for the same one: that is not what is written here.
  for (const page of [4, 3])
    expect(await keep({ kind: 'new', page }, 'Mine')).toMatchObject({
      kind: 'there',
      note: { note: 'AB' },
    })
  expect(fetched).toHaveBeenCalledTimes(2)

  fetched = answering(() =>
    fetched.mock.calls.length === 1
      ? conflict()
      : Response.json({ note: { ...kept, note: 'ABC' } }),
  )
  expect(await keep(NEW, 'ABC')).toMatchObject({
    kind: 'saved',
    note: { id: 'a', note: 'ABC' },
  })
  expect(sent(fetched).at(-1)).toEqual([
    'PATCH',
    '/api/sticky-notes/a',
    { note: 'ABC', was: 'AB' },
  ])

  // It was told of that one: what is there from now on is of somebody else.
  answering(conflict)
  expect(await keep(NEW, 'ABCD')).toMatchObject({ kind: 'there' })
})

test.each([
  ['it is deleted', new Response(null, { status: 204 }), { kind: 'gone' }],
  ['it was gone', new Response(null, { status: 404 }), { kind: 'gone' }],
  [
    'it says something else by now',
    Response.json({ note: kept }, { status: 409 }),
    { kind: 'there', note: { id: 'a', note: 'Memo' } },
  ],
  [
    'the service is down',
    new Response(null, { status: 503 }),
    { kind: 'failed' },
  ],
])(
  'F48-AC140: Given a memo that was emptied, When its note is to go, Then the page is told that %s',
  async (_, answer, told) => {
    const fetched = answering(() => answer)
    expect(await dropNote({ id: 'a b', note: 'Older' })).toMatchObject(told)
    expect(sent(fetched)).toEqual([
      ['DELETE', '/api/sticky-notes/a%20b', { was: 'Older' }],
    ])
  },
)

test('F48-AC119: Given a page whose note is being deleted, When a new one is kept there, Then the old one is gone first, or it would be in the way', async () => {
  const fetched = answering(() => Response.json({ note: kept }))
  const { deletes, keep } = keeper()
  deletes.pendingOnPage.mockReturnValue({ id: 'old', page: 3 })
  const gone = Promise.withResolvers<void>()
  deletes.commitNow.mockReturnValue(gone.promise)
  const keeping = keep(NEW)
  expect(deletes.pendingOnPage).toHaveBeenCalledExactlyOnceWith(3)
  expect(deletes.commitNow).toHaveBeenCalledExactlyOnceWith('old')
  expect(fetched).not.toHaveBeenCalled()
  gone.resolve()
  await keeping
  expect(sent(fetched)).toEqual([['POST', '/notes', { note: 'Memo', page: 3 }]])
})

test('F48-AC108: Given no connection, or an answer that is no note, When the sheet is kept, Then it can be sent again', async () => {
  const save = () =>
    saveSheet({ endpoint: '/notes' }, { kind: 'new', page: 1 }, 'Memo')
  answering(() => Promise.reject(new TypeError('offline')))
  expect(await save()).toEqual({ kind: 'failed' })
  answering(() => Response.json({ note: { id: 'a' } }))
  expect(await save()).toEqual({ kind: 'failed' })
})

const key = (given: Partial<KeyboardEvent> = {}) =>
  ({
    key: 'Enter',
    shiftKey: false,
    isComposing: false,
    keyCode: 13,
    ...given,
  }) as KeyboardEvent

test('F48-AC108: Given a memo that is written, When Enter is pressed, Then it is sent, but not to end a conversion, with Shift, or where a finger writes', () => {
  expect(sends(key())).toBe(true)
  for (const not of [
    { key: 'a' },
    { shiftKey: true },
    { isComposing: true },
    // Safari, for the key that ends a conversion.
    { keyCode: 229 },
  ])
    expect(sends(key(not))).toBe(false)
  isFinger = true
  expect(sends(key())).toBe(false)
})

test('F48-AC110: Given a sheet, When Escape is pressed, Then it is given up, but not where that ends a conversion or closes what lies over the page', () => {
  expect(givesUp(key({ key: 'Escape' }))).toBe(true)
  expect(givesUp(key())).toBe(false)
  expect(givesUp(key({ key: 'Escape', isComposing: true }))).toBe(false)
  expect(givesUp(key({ key: 'Escape', keyCode: 229 }))).toBe(false)
  isOver = true
  expect(givesUp(key({ key: 'Escape' }))).toBe(false)
})

test('F48-AC140: Given a memo that the service has, When the notes beside the slides are told, Then they hear of that note, or that it is gone', () => {
  const viewer = new EventTarget()
  const heard = vi.fn()
  for (const name of ['sticky-note-saved', 'sticky-note-gone'])
    viewer.addEventListener(name, (event) =>
      heard(name, (event as CustomEvent).detail),
    )
  const note = { id: 'a', page: 3, note: 'Memo', marked: false, createdAt: 1 }
  tellNote(viewer, note, true)
  tellGone(viewer, 'a')
  tellNote(null, note, true)
  expect(heard.mock.calls).toEqual([
    ['sticky-note-saved', { note, isKept: true }],
    ['sticky-note-gone', { id: 'a' }],
  ])
})

test('F48-AC137, F48-AC139: Given a sheet, When it comes out and goes away, Then the page has a mark for it, and hears of both', () => {
  const page = { toggleAttribute: vi.fn() }
  const viewer = new EventTarget()
  const heard = vi.fn()
  viewer.addEventListener('viewer-writing-changed', heard)
  const place = {
    closest: (selector: string) => (selector === '.viewer' ? viewer : page),
  } as unknown as HTMLElement
  tellWriting(place, true)
  tellWriting(place, false)
  expect(page.toggleAttribute.mock.calls).toEqual([
    ['data-writing', true],
    ['data-writing', false],
  ])
  expect(heard).toHaveBeenCalledTimes(2)
})

/**
 * A page that is scrolled by `scrollBy`, in a window of 700px, and the sheet that comes
 * out on it. The slides begin 148px down the page.
 */
function room({ left = 0, hasView = true } = {}) {
  vi.useFakeTimers()
  const view = Object.assign(new EventTarget(), { height: 700, pageTop: 0 })
  const kept = new Map<string, string>()
  vi.stubGlobal('innerHeight', 700)
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  })
  const scrollBy = vi.fn(({ top }: { top: number }) => {
    page.scrollY += top
    view.pageTop = page.scrollY
  })
  const page = {
    visualViewport: hasView ? view : undefined,
    scrollY: 0,
    scrollBy,
    setTimeout,
    clearTimeout,
  }
  vi.stubGlobal('window', page)
  const style = { setProperty: vi.fn(), removeProperty: vi.fn() }
  const slides = {
    getBoundingClientRect: () => ({ left, top: 148 - page.scrollY }),
  }
  const place = {
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 700 }) }),
    closest: () => ({ style, querySelector: () => slides }),
  } as unknown as HTMLElement
  return {
    page,
    scrollBy,
    style,
    open: () => makeRoomForKeys(place),
    covered: () => style.setProperty.mock.lastCall?.[1],
    /** The window tells that something of it is elsewhere, or smaller. */
    tell(what: 'resize' | 'scroll', seen: Partial<typeof view>) {
      Object.assign(view, seen)
      view.dispatchEvent(new Event(what))
    },
  }
}
afterEach(() => vi.useRealTimers())

test('F48-AC107: Given a phone, When the sheet comes out, Then it stands at once where a keyboard will leave it, with the slides at the upper edge, and once that is there exactly over it', () => {
  isFinger = true
  const { page, scrollBy, covered, open, tell } = room()
  open()
  expect(covered()).toBe('336px')
  expect(page.scrollY).toBe(148)
  // Safari moves the page as the keyboard comes, and what it tells meanwhile does not
  // fit together. To answer that would shake the page.
  scrollBy.mockClear()
  page.scrollY = 0
  tell('resize', { height: 370, pageTop: 0 })
  vi.advanceTimersByTime(100)
  page.scrollY = 129
  tell('scroll', { pageTop: 148 })
  vi.advanceTimersByTime(119)
  expect(scrollBy).not.toHaveBeenCalled()
  expect(covered()).toBe('336px')
  tell('scroll', { pageTop: 129 })
  vi.advanceTimersByTime(120)
  expect(covered()).toBe('330px')
  expect(page.scrollY).toBe(148)
})

test('F48-AC107, F48-AC123: Given a reader who is back from signing in, When the sheet comes out by itself, Then it stands at the lower edge, since no keyboard comes', () => {
  isFinger = true
  const { page, covered, open } = room()
  vi.stubGlobal('navigator', { userActivation: { isActive: false } })
  open()
  expect([page.scrollY, covered()]).toEqual([148, undefined])
  vi.advanceTimersByTime(1000)
  expect([page.scrollY, covered()]).toEqual([148, '0px'])
})

test('F48-AC107: Given a keyboard that was seen, When a sheet comes out again, Then it is where that one leaves it, and goes down where no keyboard comes', () => {
  isFinger = true
  const { covered, open, tell, style } = room()
  const stop = open()
  tell('resize', { height: 370 })
  vi.advanceTimersByTime(120)
  stop()
  expect(style.removeProperty).toHaveBeenCalledExactlyOnceWith('--covered')
  tell('resize', { height: 700 })
  open()
  expect(covered()).toBe('330px')
  vi.advanceTimersByTime(999)
  expect(covered()).toBe('330px')
  vi.advanceTimersByTime(1)
  expect(covered()).toBe('0px')
  // That one was no keyboard to go by.
  open()
  expect(covered()).toBe('330px')
})

test('F48-AC107: Given a phone on which one writes, When its reader moves the page, Then the sheet stays over the keyboard, and the page where they moved it, until the sheet is away', () => {
  isFinger = true
  const { page, scrollBy, covered, open, tell, style } = room()
  const stop = open()
  tell('resize', { height: 370 })
  vi.advanceTimersByTime(3000)
  scrollBy.mockClear()
  page.scrollY = 200
  // In Chrome what is seen moves within the page that is laid out.
  tell('scroll', { pageTop: 260 })
  expect(covered()).toBe('270px')
  vi.advanceTimersByTime(3000)
  expect(scrollBy).not.toHaveBeenCalled()
  tell('resize', { height: 380 })
  stop()
  style.setProperty.mockClear()
  vi.advanceTimersByTime(3000)
  tell('resize', { height: 700 })
  expect(style.setProperty).not.toHaveBeenCalled()
  expect(scrollBy).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

test('F48-AC107: Given a wide screen, When the sheet comes out, Then the page stays where it is until a keyboard comes', () => {
  const { page, covered, open, tell } = room({ left: 140 })
  open()
  vi.advanceTimersByTime(3000)
  expect([page.scrollY, covered()]).toEqual([0, '0px'])
  tell('resize', { height: 400 })
  vi.advanceTimersByTime(120)
  expect([page.scrollY, covered()]).toEqual([148, '300px'])
})

test('F48-AC107: Given a browser that does not tell of its keyboard, When the sheet comes out, Then the slides move and nothing else', () => {
  isFinger = true
  const { page, style, open } = room({ hasView: false })
  const stop = open()
  vi.advanceTimersByTime(3000)
  expect(page.scrollY).toBe(148)
  expect(style.setProperty).not.toHaveBeenCalled()
  stop()
})

test.each([
  [
    'some slides',
    false,
    '/@owner/talk/3?x=1&sticky=new#a',
    '/@owner/talk/3?x=1#a',
  ],
  ['slides of another site', true, '/view/a/b?x=1#sticky=new', '/view/a/b?x=1'],
])(
  'F48-AC123: Given a reader who signed in to write a note on %s, When they are back, Then the page knows it, and once only',
  (_, isExternal, marked, left) => {
    const origin = 'https://slide.example'
    const place = { href: origin + marked }
    vi.stubGlobal('location', place)
    const replaceState = vi.fn((_state: unknown, _: string, url: URL) => {
      place.href = url.href
    })
    vi.stubGlobal('history', { state: { kept: true }, replaceState })
    expect(comesBackToWrite(!isExternal)).toBe(false)
    expect(comesBackToWrite(isExternal)).toBe(true)
    expect(place.href).toBe(origin + left)
    expect(replaceState.mock.lastCall![0]).toEqual({ kept: true })
    expect(comesBackToWrite(isExternal)).toBe(false)
  },
)
