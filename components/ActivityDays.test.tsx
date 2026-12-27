import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadDays, rememberDays } from '../src/activity/activity-client'
import { daysOf, type Deeds } from '../src/activity/activity'
import { dayView } from '../src/activity/day-view'
import { parseActivityQuery } from '../src/activity/query'
import { pendingDeletes, watchRemoval } from '../src/sticky-notes/undo-store'
import {
  at,
  followed,
  goneSlide,
  hiddenSlide,
  noteOn,
  published,
} from '../src/activity/test-deeds'
import { ActivityDays } from './ActivityDays'
import { ActivityHead } from './ActivityHead'

vi.mock('../src/activity/activity-client')
vi.mock('../src/sticky-notes/undo-store')
beforeEach(() => vi.stubGlobal('window', new EventTarget()))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

const query = parseActivityQuery({})
const viewsOf = (deeds: Partial<Deeds>, memos: boolean) =>
  daysOf({ notes: [], slides: [], follows: [], ...deeds }, query).map((day) =>
    dayView(day, {
      place: { url: 'https://connpass.com/event/1/', name: 'Night #1' },
      memos,
      lang: 'en',
      now: at('2026-12-28 09:00') * 1000,
    }),
  )
const draw = (
  days: ReturnType<typeof viewsOf>,
  { next = null as string | null, memos = false } = {},
) =>
  createRoot(() =>
    ActivityDays({ lang: 'en', query, first: { days, next }, memos }),
  )

/** Every element of what was drawn, the outer ones first. */
function* elements(node: unknown): Generator<JSXNode> {
  if (Array.isArray(node)) for (const one of node) yield* elements(one)
  else if (isValidElement(node)) {
    yield node
    yield* elements(node.children)
  }
}

test('F54-AC3, F54-AC4, F54-AC5, F54-AC7, F54-AC19: Given a day of every kind and one of last year, When they are drawn, Then each says what was done', () => {
  const html = String(
    draw(
      viewsOf(
        {
          notes: [
            noteOn('talk', '2026-12-27 10:00'),
            noteOn('talk', '2026-12-27 10:01'),
            noteOn('talk', '2025-12-27 10:01'),
          ],
          slides: [published('mine', '2026-12-27 11:00', '2026-12-27 12:00')],
          follows: [
            followed('friend', '2026-12-27 13:00', { picture: '/avatars/1' }),
            followed('club', '2026-12-27 14:00', { kind: 'community' }),
          ],
        },
        false,
      ),
    ),
  )
  for (const said of [
    'Dec 27',
    ', 2025',
    'Night #1',
    '2 notes',
    '1 note',
    'Published',
    'Article published',
    'Followed',
    'src="/avatars/1"',
    'community-logo',
  ])
    expect(html).toContain(said)
})

test('F54-AC14: Given notes on slides that nobody can read, When they are drawn, Then there is no way to the slides, and those that the operator hid have no name', () => {
  const drawn = (slide: typeof goneSlide | typeof hiddenSlide) =>
    String(
      draw(
        viewsOf({ notes: [noteOn('talk', '2026-12-27 10:00', slide)] }, true),
        { memos: true },
      ),
    )
  const gone = drawn(goneSlide)
  for (const said of [
    'No longer available',
    'Old title',
    '@gone-author',
    'Memo',
  ])
    expect(gone).toContain(said)
  expect(gone).not.toContain('class="card-cover')
  const hidden = drawn(hiddenSlide)
  expect(hidden).toContain('No longer available')
  expect(hidden).not.toMatch(/Old title|gone-author|card-cover/)
})

test('F54-AC14: Given notes that are read and notes that are counted, When they are drawn, Then the slides that nobody can read are told of each that is deleted, and the others need not be', () => {
  const store = {}
  vi.mocked(pendingDeletes).mockReturnValue(store as never)
  const watched = (slide: typeof goneSlide | object, memos: boolean) => {
    vi.mocked(watchRemoval).mockClear()
    const note = (id: string) =>
      noteOn('talk', '2026-12-27 10:00', { ...slide, id })
    String(draw(viewsOf({ notes: [note('a'), note('b')] }, memos), { memos }))
    return vi.mocked(watchRemoval).mock.calls.map(([, id]) => id)
  }
  expect(watched(goneSlide, false)).toEqual(['a', 'b'])
  // The slide, and each of the notes.
  expect(watched(goneSlide, true).sort()).toEqual(['a', 'a', 'b', 'b'])
  expect(watched({}, true)).toEqual([])
})

test('F54-AC13: Given days that others follow, When asking for them fails and then works, Then the same are asked for again, and the last ones end it', async () => {
  const target = {}
  vi.stubGlobal('document', { activeElement: target })
  const view = viewsOf({ notes: [noteOn('a', '2026-12-27 10:00')] }, false)
  const drawn = draw(view, { next: '2026-12-27' })
  const all = [...elements(drawn)]
  const button = all.find(({ props }) => props.onClick)!
  const press = () => button.props.onClick({ currentTarget: target })
  const focus = vi.fn()
  all
    .find(({ props }) => props.ref)!
    .props.ref({ children: [null, { querySelector: () => ({ focus }) }] })
  vi.mocked(loadDays).mockRejectedValueOnce(new Error('offline'))
  await press()
  expect(rememberDays).not.toHaveBeenCalled()
  const older = viewsOf({ notes: [noteOn('a', '2026-12-20 10:00')] }, false)
  const answer = Promise.withResolvers<{ days: typeof older; next: null }>()
  vi.mocked(loadDays).mockReturnValueOnce(answer.promise)
  const pressed = press()
  // It is already on its way.
  await press()
  answer.resolve({ days: older, next: null })
  await pressed
  // One goes on from the day that came.
  await vi.waitFor(() => expect(focus).toHaveBeenCalledOnce())
  // There is nothing after the last.
  await press()
  expect(vi.mocked(loadDays).mock.calls).toEqual([
    [query, '2026-12-27'],
    [query, '2026-12-27'],
  ])
  expect(rememberDays).toHaveBeenCalledExactlyOnceWith(
    { ...query, days: 2 },
    expect.anything(),
  )
})

test('F54-AC14: Given days that others follow and the last ones, When they are drawn, Then only the last say what there is once their notes are gone', () => {
  const view = viewsOf({ notes: [noteOn('a', '2026-12-27 10:00')] }, true)
  const said = (next: string | null) =>
    /<div class="days-none"([^>]*)>/.exec(String(draw(view, { next })))![1]
  expect(said('2026-12-27')).toContain('hidden')
  expect(said(null)).not.toContain('hidden')
})

test('F54-AC8, F54-AC11: Given a page that is narrowed, When its head is drawn, Then the kinds lead to each other and keep the words, and the search closes to the same kind', () => {
  const head = (raw: Parameters<typeof parseActivityQuery>[0]) =>
    createRoot(() =>
      ActivityHead({ lang: 'en', query: parseActivityQuery(raw) }),
    )
  const html = String(head({ kind: 'notes', q: 'cat', days: '30' }))
  expect(html).toContain('href="/my/activity?kind=marked&amp;q=cat"')
  expect(html).toContain('href="/my/activity?q=cat"')
  expect(html).toMatch(/href="\/my\/activity\?kind=notes"[^>]*>/)
  expect(html).toMatch(/<input[^>]* name="kind" value="notes"/)
  expect(String(head({}))).not.toContain('name="kind"')
})

test('F54-AC11: Given the search was opened, When it is closed before anything is searched for, Then what was typed goes and the page stays, and a search that was made is left by the link', async () => {
  const parts = (raw: Parameters<typeof parseActivityQuery>[0]) => {
    const drawn = [
      ...elements(
        createRoot(() =>
          ActivityHead({ lang: 'en', query: parseActivityQuery(raw) }),
        ),
      ),
    ]
    const [head] = drawn
    const seen: string[] = []
    head!.props.ref({
      querySelector: (selector: string) => ({
        focus: () => seen.push(selector),
        reset: () => seen.push('reset'),
      }),
    })
    const [open, close] = drawn.filter(({ props }) => props.onClick)
    const press = (part?: JSXNode) => {
      const event = { preventDefault: vi.fn() }
      part!.props.onClick(event)
      return event.preventDefault
    }
    return { seen, open: () => press(open), close: () => press(close) }
  }
  const fresh = parts({ kind: 'notes' })
  fresh.open()
  await Promise.resolve()
  expect(fresh.seen).toEqual(['input[name="q"]'])
  expect(fresh.close()).toHaveBeenCalledOnce()
  await Promise.resolve()
  expect(fresh.seen.slice(1)).toEqual(['reset', '.activity-name button'])
  const searched = parts({ q: 'cat' })
  expect(searched.close()).not.toHaveBeenCalled()
  expect(searched.seen).toEqual([])
})
