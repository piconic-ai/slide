import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { beforeEach, expect, test, vi } from 'vitest'
import {
  connectNotes,
  showPlace,
} from '../src/sticky-notes/notes-beside-client'
import { areAway, watchAway } from '../src/sticky-notes/notes-away-client'
import { keepInSight } from '../src/sticky-notes/notes-sight-client'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import type { ViewerNote as Note } from '../src/sticky-notes/viewer-list'
import { ViewerNote } from './ViewerNote'
import { ViewerNotes } from './ViewerNotes'

vi.mock('../src/sticky-notes/notes-beside-client')
vi.mock('../src/sticky-notes/notes-sight-client')
vi.mock('../src/sticky-notes/undo-store')
vi.mock('../src/sticky-notes/notes-away-client')
const sight = { settle: vi.fn(), show: vi.fn(), dispose: vi.fn() }
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(keepInSight).mockReturnValue(sight)
})

const noteOn = (page: number | null, given: Partial<Note> = {}): Note => ({
  id: String(page),
  page,
  marked: false,
  note: `On ${page}`,
  createdAt: 1,
  ...given,
})

/** The notes as the page has them from the start. */
const draw = (
  first: Note[],
  given: Partial<Parameters<typeof ViewerNotes>[0]> = {},
) =>
  createRoot(() =>
    ViewerNotes({
      lang: 'en',
      title: 'Talk',
      slide: '/@owner/talk',
      page: 3,
      first,
      canPutAway: true,
      endpoint: '/notes',
      ...given,
    }),
  ) as unknown as JSXNode
const notes = (...given: Parameters<typeof draw>) => String(draw(...given))
const items = (html: string) => html.match(/<li[^>]*>.*?<\/li>/gs) ?? []

test('F48-AC112, F48-AC137, F48-AC114: Given notes on three pages, When the slides open on one of them, Then all are there, that one is in view, and the others lead to their pages', () => {
  const [two, three, four] = items(notes([noteOn(2), noteOn(3), noteOn(4)]))
  expect(three).toMatch(/<li[^>]*data-here="page"/)
  expect(three).toMatch(/<a[^>]*hidden/)
  for (const [html, page] of [
    [two, 2],
    [four, 4],
  ] as const) {
    expect(html).not.toMatch(/<li[^>]*data-here/)
    expect(html).not.toMatch(/<a[^>]*hidden/)
    expect(html).toContain(`href="/@owner/talk/${page}"`)
    expect(html).toContain(`aria-label="To the note on page ${page}"`)
  }
})

test('F48-AC104, F48-AC105: Given notes without a page, or slides of another site, When they are drawn, Then all are in view, and lead nowhere', () => {
  for (const html of [
    notes([noteOn(null)]),
    notes([noteOn(null), noteOn(null, { id: 'b' })], {
      slide: null,
      page: null,
    }),
  ])
    for (const item of items(html)) {
      expect(item).toMatch(/<li[^>]*data-here="always"/)
      expect(item).toMatch(/<a[^>]*hidden/)
      expect(item).not.toContain('href')
    }
})

test('F48-AC103, F48-AC120: Given a marked note, and one without a memo, When they are drawn, Then both can be seen and heard', () => {
  const [marked, none] = items(
    notes([noteOn(3, { marked: true }), noteOn(4, { note: '' })]),
  )
  expect(marked).toMatch(/Marked<.*data-marked/s)
  expect(none).not.toContain('data-marked')
  expect(none).toContain('A note without a memo')
})

test('F48-AC137: Given a reader without notes, When the page is drawn, Then the place is there for the first one, and is not seen', () => {
  expect(notes([])).toMatch(/<ul[^>]*hidden/)
  expect(notes([noteOn(1)])).not.toMatch(/<ul[^>]*hidden/)
})

test('F48-AC112, F48-AC114: Given the place for the notes, When the page starts, Then it hears of the notes and of the page in view, and makes room', async () => {
  const first = [noteOn(2), noteOn(3)]
  const list = {} as HTMLElement
  const deletes = {}
  vi.mocked(pendingDeletes).mockReturnValue(deletes as never)
  const place = draw(first)
  place.props.ref(list)
  expect(connectNotes).toHaveBeenCalledExactlyOnceWith(
    list,
    {
      lang: 'en',
      title: 'Talk',
      slide: '/@owner/talk',
      page: 3,
      first,
      endpoint: '/notes',
      externalKey: undefined,
    },
    deletes,
    {
      notes: expect.any(Function),
      view: expect.any(Function),
      writing: expect.any(Function),
      said: expect.any(Function),
    },
  )
  await Promise.resolve()
  expect(showPlace).toHaveBeenCalledExactlyOnceWith(list, true)
  // As it opens, the place itself sees to where its notes are.
  expect(keepInSight).toHaveBeenCalledExactlyOnceWith(list)
  expect(sight.settle).not.toHaveBeenCalled()
})

test('F48-AC122: Given notes that are put away on this device, When the slides open, Then there is no room for them, unless the page has no menu to bring them out with', async () => {
  vi.mocked(areAway).mockReturnValue(true)
  for (const [canPutAway, isOut] of [
    [true, false],
    [false, true],
  ] as const) {
    const place = draw([noteOn(3)], { canPutAway })
    expect(/<ul[^>]*hidden/.test(String(place))).toBe(!isOut)
    place.props.ref({})
    await Promise.resolve()
    expect(showPlace).toHaveBeenLastCalledWith({}, isOut)
  }
  expect(watchAway).toHaveBeenCalledOnce()
})

test('F48-AC122, F48-AC137: Given notes, When they are put away or brought out in the menu, and a sheet comes out, Then their place follows', async () => {
  const place = draw([noteOn(3)])
  place.props.ref({})
  const { writing } = vi.mocked(connectNotes).mock.lastCall![3]
  const change = vi.mocked(watchAway).mock.lastCall![0]
  for (const [act, isOut] of [
    [() => change(true), false],
    [() => writing(true), true],
    [() => writing(false), false],
    [() => change(false), true],
  ] as const) {
    act()
    await Promise.resolve()
    expect(showPlace).toHaveBeenLastCalledWith({}, isOut)
  }
})

test('F48-AC114, F48-AC145: Given notes beside the slides, When the page turns, one is stuck and one is changed, Then only the page that turned brings its first ones back, and the new one is shown where it is on the page in view', async () => {
  const list = { children: ['two', 'three', 'new'] }
  const place = draw([noteOn(2), noteOn(3)])
  place.props.ref(list)
  await Promise.resolve()
  const show = vi.mocked(connectNotes).mock.lastCall![3]
  const next = [noteOn(2), noteOn(3), noteOn(3, { id: 'new' })]
  for (const [act, isTurned] of [
    [() => show.view({ page: 2, total: 5 }), true],
    [() => show.view({ page: 2, total: 6 }), false],
    // Stuck on the page that was in view as they began to write.
    [() => show.notes(next, 'new'), false],
    [() => show.view({ page: 3, total: 6 }), true],
    [() => show.notes([...next]), false],
  ] as const) {
    act()
    await Promise.resolve()
    expect(sight.settle).toHaveBeenLastCalledWith(isTurned)
  }
  expect(sight.settle).toHaveBeenCalledTimes(5)
  expect(sight.show).not.toHaveBeenCalled()
  show.writing(false)
  show.notes([...next], 'new')
  await Promise.resolve()
  expect(sight.show).toHaveBeenCalledExactlyOnceWith('new')
  expect(sight.settle).toHaveBeenCalledTimes(5)
})

/** One note by itself, and what a press on it or on its menu asks for. */
function one(given: Partial<Parameters<typeof ViewerNote>[0]> = {}) {
  const onGo = vi.fn()
  const onAct = vi.fn()
  const drawn = createRoot(() =>
    ViewerNote({
      lang: 'ja',
      id: 'a',
      text: 'Memo',
      marked: false,
      isHere: false,
      page: 4,
      href: '/@owner/talk/4',
      said: '',
      onGo,
      onAct,
      ...given,
    }),
  )
  return { all: [...elements(drawn)], html: String(drawn), onGo, onAct }
}

/** Every element of what was drawn, the outer ones first. */
function* elements(node: unknown): Generator<JSXNode> {
  if (Array.isArray(node)) for (const child of node) yield* elements(child)
  else if (isValidElement(node)) {
    yield node
    yield* elements(node.children)
  }
}

test('F48-AC114: Given a note of another page, When it is pressed, Then the slides turn to its page, and with a key of the browser the page opens as that key says', () => {
  const press = (
    keys: Partial<MouseEvent> = {},
    page: number | null | undefined = 4,
  ) => {
    const { all, onGo } = one({ page })
    const preventDefault = vi.fn()
    all
      .find(({ tag }) => tag === 'a')!
      .props.onClick({
        ...keys,
        preventDefault,
      })
    return { went: onGo.mock.calls, stayed: preventDefault.mock.calls }
  }
  expect(press()).toEqual({ went: [[4]], stayed: [[]] })
  for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'])
    expect(press({ [key]: true })).toEqual({ went: [], stayed: [] })
  expect(press({}, null)).toEqual({ went: [], stayed: [] })
})

test('F48-AC116: Given a note of the page in view, When its menu is drawn, Then it can be edited, marked, copied and deleted, in this order, and the note of another page has no way to it', () => {
  const { all, html, onAct } = one({ isHere: true })
  expect(html).toMatch(/<button[^>]*aria-label="付箋の操作"/)
  const items = all.filter(({ props }) => props.onSelect)
  expect(items.map(({ children }) => children.at(-1))).toEqual([
    '編集',
    'マーカーを引く',
    'コピー',
    '削除',
  ])
  expect(items.map(({ props }) => props.variant)).toEqual([
    undefined,
    undefined,
    undefined,
    'destructive',
  ])
  for (const { props } of items) props.onSelect()
  expect(onAct.mock.calls).toEqual([['edit'], ['mark'], ['copy'], ['remove']])
  expect(one({ isHere: true, marked: true }).html).toContain('マーカーを外す')
  const trigger = (isHere: boolean) =>
    /<button[^>]*aria-label="付箋の操作"[^>]*>/.exec(one({ isHere }).html)![0]
  expect(trigger(true)).not.toContain('hidden')
  expect(trigger(false)).toContain('hidden')
})
