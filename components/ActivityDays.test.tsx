import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { loadDays, rememberDays } from '../src/activity/activity-client'
import { daysOf, type Deeds } from '../src/activity/activity'
import { dayView } from '../src/activity/day-view'
import { parseActivityQuery } from '../src/activity/query'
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

test('F54-AC13: Given days that others follow, When asking for them fails and then works, Then the same are asked for again, and the last ones end it', async () => {
  vi.stubGlobal('document', { activeElement: null })
  const view = viewsOf({ notes: [noteOn('a', '2026-12-27 10:00')] }, false)
  const drawn = draw(view, { next: '2026-12-27' })
  const button = [...elements(drawn)].find(({ props }) => props.onClick)!
  const press = () => button.props.onClick({ currentTarget: {} })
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
  // There is nothing after the last.
  await press()
  expect(vi.mocked(loadDays).mock.calls).toEqual([
    [query, '2026-12-27'],
    [query, '2026-12-27'],
  ])
  expect(rememberDays).toHaveBeenCalledExactlyOnceWith(
    { ...query, days: 2 },
    undefined,
  )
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
  const plain = [...elements(head({}))]
  expect(String(plain[0])).not.toContain('name="kind"')
  // The field has the focus once it is there.
  const focus = vi.fn()
  const field = plain.find(({ props }) => props.role === 'search')!
  field.props.ref({ querySelector: () => ({ focus }) })
  plain.find(({ props }) => props.onClick)!.props.onClick()
  return vi.waitFor(() => expect(focus).toHaveBeenCalledOnce())
})
