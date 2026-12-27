import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { saveMark } from '../src/activity/activity-client'
import { ActivityMemo } from './ActivityMemo'

vi.mock('../src/activity/activity-client')
beforeEach(() => vi.stubGlobal('window', new EventTarget()))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

/** The memo as it is first drawn, and what a press on it does. */
function memo(given: Partial<Parameters<typeof ActivityMemo>[0]> = {}) {
  const props = { id: 'n', text: 'Memo', marked: false, ...given }
  const drawn = createRoot(() => ActivityMemo({ ...props, lang: 'en' }))
  if (!isValidElement(drawn)) throw new Error('No memo')
  const button = drawn.children.find(
    (child) => isValidElement(child) && 'pressed' in child.props,
  )
  if (!isValidElement(button)) throw new Error('No button')
  return { html: String(drawn), press: () => button.props.onClick() }
}

test('F54-AC9, F54-AC10: Given notes with and without a memo, When they are drawn, Then each can be pressed, says whether it is marked, and one without a memo says so', () => {
  const { html } = memo({ marked: true })
  expect(html).toContain('aria-pressed="true"')
  expect(html).toContain('>Memo<')
  expect(memo({ text: '' }).html).toContain('A note without a memo')
})

test('F54-AC10: Given a marker that cannot be saved, When the memo is pressed twice, Then it went back in between, so both presses draw it', async () => {
  vi.mocked(saveMark).mockResolvedValue(false)
  const { press } = memo()
  press()
  await vi.waitFor(() => expect(saveMark).toHaveBeenCalledTimes(1))
  await Promise.resolve()
  press()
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
  'F54-AC10: Given a memo that is pressed %i times at once, When the first answer comes, Then only what the last press chose is sent after it, unless it is so already: %j',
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
