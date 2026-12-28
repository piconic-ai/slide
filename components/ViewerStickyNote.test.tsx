import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  comesBackToWrite,
  keepNote,
  makeRoomForKeys,
  noteBeside,
  sends,
  tellNote,
  tellWriting,
} from '../src/sticky-notes/note-sheet-client'
import { focusSlides } from '../src/share/viewer-deck-frame-client'
import { connectDraft } from '../src/sticky-notes/note-draft-client'
import { hearNoteKey } from '../src/sticky-notes/note-key-client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { ViewerStickyNote } from './ViewerStickyNote'

vi.mock('../src/sticky-notes/note-sheet-client')
vi.mock('../src/sticky-notes/undo-store')
vi.mock('../src/sticky-notes/note-draft-client')
vi.mock('../src/sticky-notes/note-key-client')
vi.mock('../src/share/viewer-deck-frame-client')
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

/** Every element of what was drawn, the outer ones first. */
function* elements(node: unknown): Generator<JSXNode> {
  if (Array.isArray(node)) for (const child of node) yield* elements(child)
  else if (isValidElement(node)) {
    yield node
    yield* elements(node.children)
  }
}

const field = { value: '', focus: vi.fn(), setSelectionRange: vi.fn() }
const button = { focus: vi.fn() }
const slides = {}
const draft = { write: vi.fn(), dispose: vi.fn() }
/** What is written is told to the tab once the press is over. */
const settled = () => new Promise(setImmediate)
const deletes = {
  isRemoved: vi.fn(),
  subscribe: vi.fn(),
}
beforeEach(() => {
  vi.mocked(connectDraft).mockReturnValue(draft)
  field.value = ''
  vi.mocked(pendingDeletes).mockReturnValue(deletes as never)
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  vi.stubGlobal('document', new EventTarget())
  vi.stubGlobal('location', {
    href: 'https://slide.example/@owner/talk/3',
    pathname: '/@owner/talk/3',
    assign: vi.fn(),
  })
})

/** The button and its sheet on the page of some slides. */
function draw(
  given: Partial<Parameters<typeof ViewerStickyNote>[0]> = {},
  dataset: DOMStringMap = { currentSlide: '/@owner/talk/5' },
) {
  const viewer = Object.assign(new EventTarget(), {
    dataset,
    querySelector: () => slides,
  })
  const drawn = createRoot(() =>
    ViewerStickyNote({
      lang: 'ja',
      slide: '/@owner/talk',
      reader: 'mei',
      endpoint: '/notes',
      ...given,
    }),
  ) as unknown as JSXNode
  const all = [...elements(drawn)]
  drawn.props.ref({
    closest: () => viewer,
    querySelector: (selector: string) =>
      selector === 'textarea' ? field : button,
    contains: (part: unknown) => part === button || part === field,
  })
  const pressed = all.filter(({ props }) => props.onClick)
  const written = all.find(({ props }) => props.onKeyDown)!
  return {
    html: String(drawn),
    viewer,
    press: () => pressed[0]!.props.onClick(),
    giveUp: () => pressed[1]!.props.onClick(),
    undo: () => pressed[2]!.props.onClick(),
    key: (event: object) => written.props.onKeyDown(event),
    write(text: string) {
      field.value = text
      written.props.onInput()
    },
  }
}

test('F48-AC107, F48-AC130: Given the page of some slides, When it is drawn in each language, Then the button is there with its word, and the sheet with a name, away until it is wanted', () => {
  for (const [lang, word, memo, close] of [
    ['ja', '付箋', 'メモ', '閉じる'],
    ['en', 'Note', 'Memo', 'Close'],
  ] as const) {
    const { html } = draw({ lang })
    expect(html).toMatch(
      new RegExp(`<button[^>]+sticky-trigger(?:(?!</button>).)*>${word}<`, 's'),
    )
    expect(html).toMatch(/<div[^>]*note-sheet[^>]*hidden/)
    expect(html).toMatch(new RegExp(`<textarea[^>]*aria-label="${memo}"`))
    expect(html).toContain(`aria-label="${close}"`)
    // Colours are gone, and so is what covered the slides.
    expect(html).not.toMatch(/type="radio"|<dialog/)
  }
})

test('F48-AC150, F48-AC151: Given the button in each language, When it is drawn, Then it shows a sign alone, has a name for a screen reader, and has the words and the key for one who points at it', () => {
  for (const [lang, name, words] of [
    ['ja', '付箋', '付箋を貼る'],
    ['en', 'Note', 'Stick a note'],
  ] as const) {
    const button = /<button[^>]*sticky-trigger.*?<\/button>/s.exec(
      draw({ lang }).html,
    )![0]
    const [, before] = /^<button[^>]*>(.*?)<span class="visually-hidden"/s.exec(
      button,
    )!
    expect(before).toContain('class="sticky-mark"')
    expect(before!.replace(/<[^>]*>/g, '').trim()).toBe('')
    expect(button).toMatch(
      new RegExp(`<span class="visually-hidden"[^>]*>${name}</span>`),
    )
    const [, beside] = /<span class="tooltip"([^]*)/.exec(button)!
    expect(beside).toContain('aria-hidden="true"')
    expect(beside).toContain(`>${words}<`)
    expect(beside).toMatch(/<kbd(?![^>]*hidden)[^>]*>M</)
  }
})

test('F48-AC108: Given the slides on page five, When the button is pressed, a memo written and Enter pressed, Then it is kept for that page, and the page is told', async () => {
  const { viewer, press, key } = draw()
  press()
  expect(tellWriting).toHaveBeenCalledExactlyOnceWith(expect.anything(), true)
  expect(makeRoomForKeys).toHaveBeenCalledOnce()
  expect(field.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  field.value = 'A memo'
  const note = { id: 'a' }
  vi.mocked(keepNote).mockResolvedValue({ kind: 'saved', note } as never)
  vi.mocked(sends).mockReturnValueOnce(false).mockReturnValueOnce(true)
  const enter = { target: field, preventDefault: vi.fn() }
  key(enter)
  expect(keepNote).not.toHaveBeenCalled()
  key(enter)
  expect(enter.preventDefault).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(tellNote).toHaveBeenCalledOnce())
  expect(keepNote).toHaveBeenCalledExactlyOnceWith(
    { endpoint: '/notes', externalKey: undefined },
    { kind: 'new', page: 5, id: expect.any(String) },
    'A memo',
  )
  expect(tellNote).toHaveBeenCalledWith(viewer, note, true)
  expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), false)
})

test('F48-AC104, F48-AC105: Given slides of another site, or some that do not tell their page, When a note is begun, Then it is on none, or on that of the address', async () => {
  vi.mocked(keepNote).mockResolvedValue({ kind: 'failed' })
  for (const [given, page] of [
    [{ externalKey: 'https://slides.example/talk' }, null],
    [{}, 3],
  ] as const) {
    const { press } = draw(given, {})
    press()
    field.value = 'A memo'
    press()
    await vi.waitFor(() =>
      expect(keepNote).toHaveBeenLastCalledWith(
        expect.objectContaining(given),
        { kind: 'new', page, id: expect.any(String) },
        'A memo',
      ),
    )
  }
})

test('F48-AC109: Given one who writes, When a button beside the memo is pressed, Then the memo keeps the focus, and else the buttons take it', () => {
  class Part {
    constructor(readonly isIn: boolean) {}
    closest = (selector: string) =>
      this.isIn && selector === 'button' ? this : null
  }
  vi.stubGlobal('Element', Part)
  const { viewer, press } = draw()
  const pressOn = (target: Part) => {
    const down = new Event('mousedown', { cancelable: true })
    Object.defineProperty(down, 'target', { value: target })
    viewer.dispatchEvent(down)
    return down.defaultPrevented
  }
  expect(pressOn(new Part(true))).toBe(false)
  press()
  expect(pressOn(new Part(true))).toBe(true)
  // The text can be selected, and the row of pages dragged.
  expect(pressOn(new Part(false))).toBe(false)
})

test('F48-AC110: Given a draft, When it is given up and had back, Then it is on the sheet again', () => {
  const { press, giveUp, undo } = draw()
  press()
  field.value = 'A draft'
  giveUp()
  expect(button.focus).toHaveBeenCalledOnce()
  field.value = ''
  undo()
  expect(field.value).toBe('A draft')
  giveUp()
})

test('F48-AC152, F48-AC149: Given one who turns the slides, stands elsewhere or nowhere on the page, When M brings the sheet out and it is given up, Then they are back where they were, or at the button', () => {
  class Link {
    isConnected = true
    focus = vi.fn()
  }
  const { giveUp, press } = draw()
  const [heard, frame, byKey] = vi.mocked(hearNoteKey).mock.lastCall!
  expect([heard, frame]).toEqual([button, slides])
  const link = new Link()
  const gone = Object.assign(new Link(), { isConnected: false })
  const body = new Link()
  Object.assign(document, { body })
  for (const [at, back] of [
    [slides, focusSlides],
    [link, link.focus],
    [gone, button.focus],
    [body, button.focus],
    [button, button.focus],
  ] as const) {
    vi.mocked(focusSlides).mockClear()
    button.focus.mockClear()
    Object.assign(document, { activeElement: at })
    byKey()
    expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), true)
    giveUp()
    expect(back).toHaveBeenCalledOnce()
  }
  // The next one is brought out with the button.
  Object.assign(document, { activeElement: slides })
  vi.mocked(focusSlides).mockClear()
  press()
  giveUp()
  expect(focusSlides).not.toHaveBeenCalled()
})

test('F48-AC117: Given the menu of a note, When it asks for the note to be edited, Then its memo is on the sheet', () => {
  const { viewer } = draw()
  viewer.dispatchEvent(
    new CustomEvent('sticky-note-edit', {
      detail: { id: 'a', page: 5, note: 'Memo' },
    }),
  )
  expect(field.value).toBe('Memo')
  expect(field.setSelectionRange).toHaveBeenLastCalledWith(4, 4)
})

test('F48-AC101: Given a note that was stuck, When the button is pressed again, Then an empty sheet is out for another one', async () => {
  const { press } = draw()
  vi.mocked(keepNote).mockResolvedValue({ kind: 'saved', note: NOTE })
  for (const memo of ['One', 'Another']) {
    press()
    expect(field.value).toBe('')
    field.value = memo
    press()
    await vi.waitFor(() =>
      expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), false),
    )
  }
  const sheets = vi.mocked(keepNote).mock.calls.map(([, sheet]) => sheet.id)
  expect(new Set(sheets).size).toBe(2)
})

test('F48-AC119: Given the memo of a note on the sheet, When that note is deleted, Then the sheet is away', () => {
  const { viewer } = draw()
  viewer.dispatchEvent(
    new CustomEvent('sticky-note-edit', {
      detail: { id: 'a', page: 5, note: 'Memo' },
    }),
  )
  expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), true)
  deletes.isRemoved.mockImplementation((id) => id === 'a')
  deletes.subscribe.mock.lastCall![0]()
  expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), false)
})

test('F48-AC108: Given slides that tell their page after the sheet came out, When the memo is kept, Then it is for that page', async () => {
  vi.mocked(keepNote).mockResolvedValue({ kind: 'failed' })
  vi.stubGlobal('location', { ...location, pathname: '/@owner/talk' })
  const { viewer, press } = draw({}, {})
  press()
  viewer.dataset.currentSlide = '/@owner/talk'
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  field.value = 'A memo'
  press()
  await vi.waitFor(() => expect(keepNote).toHaveBeenCalledOnce())
  expect(vi.mocked(keepNote).mock.lastCall!.slice(1)).toEqual([
    { kind: 'new', page: 1, id: expect.any(String) },
    'A memo',
  ])
})

test('F48-AC111: Given a sheet, When one writes on it and gives it up, Then the tab has what is written, and no more after that', async () => {
  const { press, write, giveUp, undo } = draw({
    externalKey: 'https://a.example',
  })
  expect(connectDraft).toHaveBeenCalledExactlyOnceWith(
    '/noteshttps://a.example',
    'mei',
    expect.anything(),
  )
  const sheet = { kind: 'new', page: null, id: expect.any(String) }
  const written = { sheet, text: 'A draft' }
  for (const [act, held] of [
    [press, null],
    [() => write('A draft'), written],
    [giveUp, null],
    [undo, written],
    [() => write('  '), null],
  ] as const) {
    act()
    await settled()
    expect(draft.write).toHaveBeenLastCalledWith(held)
  }
})

const NOTE = {
  id: 'a',
  page: 3,
  note: 'Kept',
  marked: false,
  createdAt: 1,
}
/** What the page does with a draft that the tab holds, or once its reader is gone. */
const shown = () => vi.mocked(connectDraft).mock.lastCall![2]

test('F48-AC111: Given a tab with a draft, When its reader is back on the slides, Then it is on the sheet, but not what was kept as they left', async () => {
  const back = (text: string) => {
    draw()
    shown().resume({ kind: 'new', page: 3, id: NOTE.id }, text)
  }
  vi.mocked(noteBeside).mockImplementation((_viewer, id) =>
    id === NOTE.id ? NOTE : undefined,
  )
  back('Kept ')
  expect(tellWriting).not.toHaveBeenCalled()
  expect(draft.write).toHaveBeenLastCalledWith(null)
  back('A draft')
  expect(tellWriting).toHaveBeenCalledExactlyOnceWith(expect.anything(), true)
  expect(field.value).toBe('A draft')
})

test('F48-AC123: Given a reader who is back from signing in to write, When the page has settled, Then an empty sheet is out, and is not taken for something they wrote', async () => {
  vi.mocked(comesBackToWrite).mockReturnValue(true)
  draw()
  await settled()
  expect(tellWriting).toHaveBeenCalledExactlyOnceWith(expect.anything(), true)
  expect(field.value).toBe('')
  expect(draft.write.mock.calls).toEqual([[null]])
})

test('F48-AC111, F48-AC108: Given a draft from before the slides had told their page, When it is on the sheet again, Then it is for the page in view', async () => {
  draw()
  shown().resume({ kind: 'new', page: null, id: 'sheet' }, 'A draft')
  await settled()
  expect(draft.write).toHaveBeenLastCalledWith({
    sheet: { kind: 'new', page: 5, id: 'sheet' },
    text: 'A draft',
  })
})

test('F48-AC111: Given what a reader writes, When they are gone, Then it is not on the page any more', () => {
  const { press, write } = draw()
  press()
  write('A draft')
  shown().clear()
  expect(field.value).toBe('')
  expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), false)
})

test('F48-AC16: Given a session that ended, When a memo is sent, Then its reader is led to sign in, and back to this page', async () => {
  vi.mocked(keepNote).mockResolvedValue({ kind: 'login' })
  const { press } = draw()
  press()
  field.value = 'A memo'
  press()
  await vi.waitFor(() =>
    expect(location.assign).toHaveBeenCalledExactlyOnceWith(
      '/my/sticky-notes/new?slide=%2F%40owner%2Ftalk%2F5',
    ),
  )
})
