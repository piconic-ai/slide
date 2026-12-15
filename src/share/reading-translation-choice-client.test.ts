import { afterEach, expect, test, vi } from 'vitest'
import { listenReadingTranslation } from './reading-translation-listen-client'
import { choiceAllowsTranslation } from './translation-choice'
import { createTranslationChoice } from './translation-choice-client'
import { READING_TRANSLATION_POSITION_EVENT } from './viewer-translation-events'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(
  choice: ReturnType<typeof createTranslationChoice>,
  open = false,
) {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
  vi.stubGlobal('crypto', { randomUUID: () => 'request' })
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const events = new EventTarget()
  const origin = 'https://deck.example'
  const child = { postMessage: vi.fn() }
  const marks = new Set<string>()
  const box = {
    firstElementChild: child,
    querySelector: (): EventTarget => frame,
  }
  const frame = Object.assign(new EventTarget(), {
    src: origin + '/#1',
    parentElement: box,
    contentWindow: child,
    contentDocument: null,
    hasAttribute: (name: string) => marks.has(name),
    setAttribute: (name: string) => marks.add(name),
    removeAttribute: (name: string) => marks.delete(name),
  })
  const column = {
    hasAttribute: () => false,
    contains: (node: unknown) => node === frame,
    querySelectorAll: () => [box],
  } as unknown as HTMLElement
  const find = vi.fn(() => column)
  const get = vi.fn(async () => ['Hello'])
  const controls = listenReadingTranslation(
    events,
    find,
    {
      source: { answered: () => undefined, get },
      target: 'en',
      caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
      now: () => Date.now(),
      allowsTranslation: () => choiceAllowsTranslation(choice.read()),
    },
    open,
  )
  const report = (data: unknown) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), { source: child, origin, data }),
    )
  function position() {
    const detail = {
      count: 1,
      scrollTop: 0,
      viewportHeight: 100,
      stride: 100,
      range: { first: 1, last: 1 },
    }
    events.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_POSITION_EVENT, { detail }),
    )
  }
  function queueText() {
    position()
    report({ type: 'slide:page', page: 1 })
    report({
      type: 'slide:text',
      page: 1,
      id: 'request',
      texts: ['こんにちは'],
    })
  }
  return {
    ...controls,
    find,
    get,
    marks,
    position,
    queueText,
    post: child.postMessage,
    async read() {
      queueText()
      await vi.advanceTimersByTimeAsync(600)
    },
  }
}

test('F50-AC86: Given a held reading frame with queued text, When a position arrives after choosing original, Then the frame is restored and later positions request nothing', async () => {
  const choice = createTranslationChoice()
  choice.dispatch({ kind: 'shown' })
  const view = setup(choice)
  view.marks.add(HOLD_ATTRIBUTE)
  view.queueText()
  expect(view.post).toHaveBeenCalledWith(
    { type: 'slide:text-request', id: 'request' },
    'https://deck.example',
  )
  expect(view.marks.has(HOLD_ATTRIBUTE)).toBe(true)
  choice.dispatch({ kind: 'original' })
  view.position()
  expect(view.post).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    'https://deck.example',
  )
  expect(view.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  view.post.mockClear()
  await view.read()
  expect(view.post).not.toHaveBeenCalled()
  expect(view.get).not.toHaveBeenCalled()
  view.dispose()
})

test('F50-AC86: Given an active reading watcher, When stopped directly, Then it restores the held frame once and cancels pending work', async () => {
  const view = setup(createTranslationChoice())
  view.marks.add(HOLD_ATTRIBUTE)
  view.queueText()
  view.post.mockClear()
  view.stop()
  view.stop()
  await vi.runAllTimersAsync()
  expect(view.post.mock.calls).toEqual([
    [{ type: 'slide:original' }, 'https://deck.example'],
  ])
  expect(view.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(view.get).not.toHaveBeenCalled()
  view.dispose()
})

test.each(['before mount', 'while closed'])(
  'F50-AC86: Given original was chosen %s, When the column reports its position and text, Then no watcher, frame request, translation or hold starts',
  async (when) => {
    const choice = createTranslationChoice()
    choice.dispatch({ kind: 'shown' })
    if (when === 'before mount') choice.dispatch({ kind: 'original' })
    const view = setup(choice, when === 'before mount')
    if (when === 'while closed') choice.dispatch({ kind: 'original' })
    await view.read()
    expect(view.find).not.toHaveBeenCalled()
    expect(view.post).not.toHaveBeenCalled()
    expect(view.get).not.toHaveBeenCalled()
    expect(view.marks.has(HOLD_ATTRIBUTE)).toBe(false)
    view.dispose()
  },
)

test('F50-AC86: Given automatic translation has shown a page, When vertical reading opens, Then the frame receives its translation', async () => {
  const choice = createTranslationChoice()
  choice.dispatch({ kind: 'shown' })
  const view = setup(choice)
  await view.read()
  expect(view.post).toHaveBeenCalledWith(
    { type: 'slide:page-request' },
    'https://deck.example',
  )
  expect(view.get).toHaveBeenCalledWith(['こんにちは'])
  expect(view.post).toHaveBeenCalledWith(
    { type: 'slide:translation', id: 'request', texts: ['Hello'] },
    'https://deck.example',
  )
  view.dispose()
})
