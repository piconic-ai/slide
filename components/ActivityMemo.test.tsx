import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { goOnFrom } from '../src/activity/activity-client'
import { saveMark } from '../src/sticky-notes/mark-client'
import { say } from '../src/sticky-notes/note-said-client'
import { pendingDeletes, watchRemoval } from '../src/sticky-notes/undo-store'
import { ActivityMemo } from './ActivityMemo'

vi.mock('../src/activity/activity-client')
vi.mock('../src/sticky-notes/mark-client')
vi.mock('../src/sticky-notes/note-said-client')
vi.mock('../src/sticky-notes/undo-store')
beforeEach(() => vi.stubGlobal('window', new EventTarget()))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

/** The memo as it is first drawn, and what a press on it does. */
function memo(given: Partial<Parameters<typeof ActivityMemo>[0]> = {}) {
  const drawn = createRoot(() =>
    ActivityMemo({
      id: 'n',
      text: 'Memo',
      marked: false,
      closed: false,
      lang: 'en',
      ...given,
    }),
  )
  if (!isValidElement(drawn)) throw new Error('No memo')
  const all = [...elements(drawn)]
  const button = all.find(({ props }) => 'pressed' in props)
  if (!button) throw new Error('No button')
  return {
    html: String(drawn),
    row: drawn,
    press: () => button.props.onClick(),
    /** Chooses from the menu of the note. */
    choose: (name: string) =>
      all
        .find(
          ({ props, children }) => props.onSelect && children.includes(name),
        )!
        .props.onSelect(),
  }
}

/** Every element of what was drawn, the outer ones first. */
function* elements(node: unknown): Generator<JSXNode> {
  if (Array.isArray(node)) for (const one of node) yield* elements(one)
  else if (isValidElement(node)) {
    yield node
    yield* elements(node.children)
  }
}

test('F54-AC21, F54-AC22: Given notes with and without a memo, When they are drawn, Then each can be pressed, says whether it is marked, and one without a memo says so', () => {
  const { html } = memo({ marked: true })
  expect(html).toContain('aria-pressed="true"')
  expect(html).toContain('>Memo<')
  expect(memo({ text: '' }).html).toContain('A note without a memo')
})

test('F54-AC22: Given a marker that cannot be saved, When the memo is pressed twice, Then it went back in between, and that is said, so both presses draw it', async () => {
  vi.mocked(saveMark).mockResolvedValue(false)
  const { press } = memo()
  press()
  await vi.waitFor(() => expect(say).toHaveBeenLastCalledWith('changeError'))
  press()
  expect(say).toHaveBeenLastCalledWith(null)
  await vi.waitFor(() => expect(saveMark).toHaveBeenCalledTimes(2))
  expect(vi.mocked(saveMark).mock.calls).toEqual([
    ['n', true],
    ['n', true],
  ])
})

test.each([
  [2, [true, false]],
  [3, [true]],
  [4, [true, false]],
])(
  'F54-AC22: Given a memo that is pressed %i times at once, When the first answer comes, Then only what the last press chose is sent after it, unless it is so already: %j',
  async (presses, sent) => {
    const first = Promise.withResolvers<boolean>()
    vi.mocked(saveMark)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(true)
    const { press } = memo()
    for (let n = 0; n < presses; n++) press()
    expect(vi.mocked(saveMark).mock.calls).toEqual([['n', true]])
    first.resolve(true)
    // Past every answer that is there to come.
    await new Promise(setImmediate)
    expect(vi.mocked(saveMark).mock.calls).toEqual(
      sent.map((marked) => ['n', marked]),
    )
  },
)

test('F54-AC14: Given notes on slides that can be opened and on some that cannot, When they are drawn, Then only the latter have a menu, with nothing to copy where there is no memo', () => {
  expect(memo().html).not.toContain('Note actions')
  const { html } = memo({ closed: true })
  expect(html).toContain('aria-label="Note actions"')
  expect(html).toMatch(/Copy<.*Delete</)
  const empty = memo({ closed: true, text: '' }).html
  expect(empty).toContain('Delete')
  expect(empty).not.toContain('Copy')
})

test('F54-AC14: Given a note on slides that nobody can open, When it is copied, Then the memo alone is, with no source, and it is said what came of it', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  await memo({ closed: true, text: 'Two\nlines' }).choose('Copy')
  expect(writeText).toHaveBeenCalledExactlyOnceWith('Two\nlines')
  expect(say).toHaveBeenLastCalledWith('copied')
  writeText.mockRejectedValue(new Error('denied'))
  await memo({ closed: true }).choose('Copy')
  expect(say).toHaveBeenLastCalledWith('copyFailed')
})

test('F54-AC14: Given the only note of a day, When it is deleted, Then one goes on from its day once it is away', () => {
  const store = { remove: vi.fn() }
  vi.mocked(pendingDeletes).mockReturnValue(store as never)
  const { row, choose } = memo({ closed: true })
  expect(watchRemoval).toHaveBeenCalledExactlyOnceWith(
    store,
    'n',
    expect.any(Function),
  )
  const day = {}
  row.props.ref({ closest: () => day })
  vi.mocked(goOnFrom).mockImplementation(() =>
    // Not to its own button.
    expect(store.remove).toHaveBeenCalledOnce(),
  )
  choose('Delete')
  expect(store.remove).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: 'n', page: null }),
  )
  expect(goOnFrom).toHaveBeenCalledExactlyOnceWith(day)
})
