import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  makeRoomForKeys,
  saveSheet,
  sends,
  tellWriting,
} from '../src/sticky-notes/note-sheet-client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { ViewerStickyNote } from './ViewerStickyNote'

vi.mock('../src/sticky-notes/note-sheet-client')
vi.mock('../src/sticky-notes/undo-store')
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
const deletes = {
  pendingOnPage: vi.fn(),
  commitNow: vi.fn(async () => {}),
  isRemoved: vi.fn(),
  subscribe: vi.fn(),
}
beforeEach(() => {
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

/** The button and its sheet on the page of some slides, and what the card has to write on. */
function draw(
  given: Partial<Parameters<typeof ViewerStickyNote>[0]> = {},
  dataset: DOMStringMap = { currentSlide: '/@owner/talk/5' },
  card: { focus: () => void } | null = null,
) {
  const viewer = Object.assign(new EventTarget(), {
    dataset,
    hasAttribute: () => card !== null,
    querySelector: () => card,
  })
  const drawn = createRoot(() =>
    ViewerStickyNote({
      lang: 'ja',
      slide: '/@owner/talk',
      endpoint: '/notes',
      ...given,
    }),
  ) as unknown as JSXNode
  const all = [...elements(drawn)]
  drawn.props.ref({
    closest: () => viewer,
    querySelector: (selector: string) =>
      selector === 'textarea' ? field : button,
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

test('F48-AC108: Given the slides on page five, When the button is pressed, a memo written and Enter pressed, Then it is kept for that page, and the page is told', async () => {
  const { viewer, press, key } = draw()
  const saved = vi.fn()
  viewer.addEventListener('sticky-note-saved', (event) =>
    saved((event as CustomEvent).detail),
  )
  press()
  expect(tellWriting).toHaveBeenCalledExactlyOnceWith(expect.anything(), true)
  expect(makeRoomForKeys).toHaveBeenCalledOnce()
  expect(field.focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  field.value = 'A memo'
  const note = { id: 'a' }
  vi.mocked(saveSheet).mockResolvedValue({ kind: 'saved', note } as never)
  vi.mocked(sends).mockReturnValueOnce(false).mockReturnValueOnce(true)
  const enter = { target: field, preventDefault: vi.fn() }
  key(enter)
  expect(saveSheet).not.toHaveBeenCalled()
  key(enter)
  expect(enter.preventDefault).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(saveSheet).toHaveBeenCalledExactlyOnceWith(
    { endpoint: '/notes', externalKey: undefined },
    { kind: 'new', page: 5 },
    'A memo',
  )
  expect(saved).toHaveBeenCalledWith({ note })
  expect(tellWriting).toHaveBeenLastCalledWith(expect.anything(), false)
})

test('F48-AC104, F48-AC105: Given slides of another site, or some that do not tell their page, When a note is begun, Then it is on none, or on that of the address', async () => {
  vi.mocked(saveSheet).mockResolvedValue({ kind: 'failed' })
  for (const [given, page] of [
    [{ externalKey: 'https://slides.example/talk' }, null],
    [{}, 3],
  ] as const) {
    const { press } = draw(given, {})
    press()
    field.value = 'A memo'
    press()
    await vi.waitFor(() =>
      expect(saveSheet).toHaveBeenLastCalledWith(
        expect.objectContaining(given),
        { kind: 'new', page },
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

test('F48-AC117, F48-AC128: Given the card of the last page is out, When a note is begun, or that of the page in view edited, Then one writes on the card, and on the sheet for a note of a page that the slides no longer have', () => {
  const card = { focus: vi.fn() }
  const { viewer, press } = draw({}, { currentSlide: '/@owner/talk/5' }, card)
  const edit = (page: number) =>
    viewer.dispatchEvent(
      new CustomEvent('sticky-note-edit', {
        detail: { id: 'a', page, note: 'Memo' },
      }),
    )
  press()
  edit(5)
  expect(card.focus).toHaveBeenCalledTimes(2)
  expect(tellWriting).not.toHaveBeenCalled()
  edit(27)
  expect(field.value).toBe('Memo')
  expect(card.focus).toHaveBeenCalledTimes(2)
})

test('Given a page with a note that is being deleted, When a new one is kept there, Then the old one is gone first, or it would take the new one along', async () => {
  const order: string[] = []
  deletes.pendingOnPage.mockReturnValue({ id: 'old' })
  deletes.commitNow.mockImplementation(async () => void order.push('deleted'))
  vi.mocked(saveSheet).mockImplementation(async () => {
    order.push('kept')
    return { kind: 'failed' }
  })
  const { press } = draw()
  press()
  field.value = 'A memo'
  press()
  await vi.waitFor(() => expect(order).toEqual(['deleted', 'kept']))
  expect(deletes.pendingOnPage).toHaveBeenCalledExactlyOnceWith(5)
})

/** Answers the sheet as the notes beside the slides do: this one is on page five. */
const there = (viewer: EventTarget) => {
  const note = { id: 'old', page: 5, note: 'Memo' }
  viewer.addEventListener('sticky-note-ask', (event) => {
    const { detail } = event as CustomEvent
    if (detail.page === note.page) detail.note = note
  })
}

test('F48-AC117: Given a page that has a note, while it holds no more than one, When the button is pressed, Then that one is on the sheet, and on another page there is an empty one', () => {
  const { viewer, press, giveUp } = draw()
  there(viewer)
  press()
  expect(field.value).toBe('Memo')
  giveUp()
  viewer.dataset.currentSlide = '/@owner/talk/6'
  press()
  expect(field.value).toBe('')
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
  vi.mocked(saveSheet).mockResolvedValue({ kind: 'failed' })
  vi.stubGlobal('location', { ...location, pathname: '/@owner/talk' })
  const { viewer, press } = draw({}, {})
  press()
  viewer.dataset.currentSlide = '/@owner/talk'
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  field.value = 'A memo'
  press()
  await vi.waitFor(() =>
    expect(saveSheet).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { kind: 'new', page: 1 },
      'A memo',
    ),
  )
})

test('Given a new memo whose page has got a note meanwhile, When it is kept, Then it goes on after that one, and not over it', async () => {
  vi.mocked(saveSheet).mockResolvedValue({ kind: 'failed' })
  const { viewer, press } = draw()
  press()
  // One that was given up and had back, or whose deletion failed.
  there(viewer)
  field.value = 'A memo'
  press()
  await vi.waitFor(() =>
    expect(saveSheet).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ endpoint: '/notes' }),
      { kind: 'edit', id: 'old', page: 5, was: 'Memo' },
      'Memo\nA memo',
    ),
  )
})

test('F48-AC16: Given a session that ended, When a memo is sent, Then its reader is led to sign in, and back to this page', async () => {
  vi.mocked(saveSheet).mockResolvedValue({ kind: 'login' })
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
