import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerTranslation } from './viewer-translation-client'

afterEach(() => vi.unstubAllGlobals())

test('F50-AC86: Given two independent translation choices, When one changes, Then its active subscriber is notified and the other choice stays unchanged', () => {
  const choice = createTranslationChoice()
  const other = createTranslationChoice()
  const listener = vi.fn(() => choice.read().kind)
  const unsubscribe = choice.subscribe(listener)
  choice.dispatch({ kind: 'shown' })
  choice.dispatch({ kind: 'shown' })
  unsubscribe()
  choice.dispatch({ kind: 'original' })
  expect(listener).toHaveBeenCalledOnce()
  expect(listener).toHaveReturnedWith('auto-seen')
  expect(choice.read().kind).toBe('original')
  expect(other.read().kind).toBe('auto-unseen')
})

function view() {
  const choice = createTranslationChoice()
  const origin = 'https://slides.example'
  const messages = new EventTarget()
  vi.stubGlobal('window', messages)
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { contains: () => false } },
    }),
  )
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const postMessage = vi.fn()
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin },
    contentWindow: { postMessage },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const answer = Promise.withResolvers<readonly string[] | null>()
  const get = vi.fn(() => answer.promise)
  const onShown = vi.fn()
  const controls = watchViewerTranslation(
    frame as unknown as HTMLIFrameElement,
    {
      choice,
      source: { answered: () => undefined, get, page: get },
      target: 'en',
      label: 'Translated',
      caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
      paused: () => false,
      onShown,
    },
  )
  const report = (data: unknown) =>
    messages.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
      }),
    )
  report({ type: 'slide:page', page: 1, total: 3 })
  const id = postMessage.mock.lastCall![0].id
  report({ type: 'slide:text', page: 1, id, texts: ['一'] })
  expect(get).toHaveBeenCalledOnce()
  return { choice, controls, answer, get, onShown, postMessage, report, id }
}

test.each([{ reply: ['One'] }, { reply: null }])(
  'F50-AC86: Given a pending first translation, When original is chosen before $reply arrives, Then the late answer and confirmation cannot change the display',
  async ({ reply }) => {
    const v = view()
    v.controls.showOriginal()
    expect(v.choice.read().kind).toBe('original')
    expect(v.postMessage).toHaveBeenCalledWith(
      { type: 'slide:original' },
      'https://slides.example',
    )
    v.postMessage.mockClear()
    v.answer.resolve(reply)
    await v.answer.promise
    v.report({ type: 'slide:translated', id: v.id })
    v.report({ type: 'slide:page', page: 2 })
    v.controls.resume()
    expect(v.postMessage).not.toHaveBeenCalled()
    expect(v.onShown.mock.calls).toEqual([[false]])
    expect(v.choice.read().kind).toBe('original')
    v.controls.dispose()
  },
)

test('F50-AC86: Given a displayed translation, When original is chosen, Then the choice changes before the frame resets and late prefetch text is ignored', async () => {
  const v = view()
  v.answer.resolve(['One'])
  await v.answer.promise
  expect(v.choice.read().kind).toBe('auto-unseen')
  v.report({ type: 'slide:translated', id: v.id })
  expect(v.choice.read().kind).toBe('auto-seen')
  const ahead = v.postMessage.mock.calls.find(([m]) => m.page === 2)![0]
  v.postMessage.mockImplementation(() => {
    expect(v.choice.read().kind).toBe('original')
  })
  v.controls.showOriginal()
  expect(v.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    'https://slides.example',
  )
  v.postMessage.mockClear()
  v.report({ type: 'slide:text', page: 2, id: ahead.id, texts: ['二'] })
  v.report({ type: 'slide:translated', id: v.id })
  await Promise.resolve()
  expect(v.get).toHaveBeenCalledOnce()
  expect(v.postMessage).not.toHaveBeenCalled()
  expect(v.onShown.mock.calls).toEqual([[true], [false]])
  v.controls.dispose()
})
