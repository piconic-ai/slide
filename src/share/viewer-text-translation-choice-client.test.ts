import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerText } from './viewer-text-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(firstResponse?: Response) {
  vi.useFakeTimers()
  const reply = Promise.withResolvers<Response>()
  const send = vi.fn(() => reply.promise)
  if (firstResponse) send.mockResolvedValueOnce(firstResponse)
  vi.stubGlobal('fetch', send)
  vi.stubGlobal('document', { title: '星空 - @owner - slide.community' })
  const choice = createTranslationChoice()
  const heading = {
    textContent: '星空',
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ height: 40 }),
    dataset: {},
  }
  const viewer = {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelector: (selector: string) =>
      selector.startsWith('.viewer-title h1') ? heading : null,
  } as unknown as Element
  watchViewerText(viewer, {
    choice,
    source: createTranslationSource('/translate', 'en'),
    caps: { maxSentences: 1, maxSentenceChars: 200, maxTotalChars: 200 },
    target: 'en',
  })
  const finish = async () => {
    reply.resolve(Response.json({ translated: true, texts: ['Stars'] }))
    await vi.advanceTimersByTimeAsync(0)
  }
  const read = () => heading.textContent
  return { choice, read, finish, send }
}

test('F50-AC113 F50-AC289: Given a pending answer, When switching to original and back to auto, Then the title keeps its own words until the answer replaces them', async () => {
  const { choice, read, finish } = setup()
  choice.dispatch({ kind: 'original' })
  choice.dispatch({ kind: 'auto' })
  expect(read()).toBe('星空')
  await finish()
  expect(read()).toBe('Stars')
})

test('F50-AC113 F50-AC116: Given a pending answer, When switching from original to auto and back, Then the title keeps its own words even after the answer arrives', async () => {
  const { choice, read, finish } = setup()
  choice.dispatch({ kind: 'original' })
  choice.dispatch({ kind: 'auto' })
  choice.dispatch({ kind: 'original' })
  await finish()
  expect(read()).toBe('星空')
})

test('F50-AC113 F50-AC114: Given a failed request, When automatic translation retries, Then the title keeps its own words until success', async () => {
  const { choice, read, finish, send } = setup(Response.error())
  await vi.advanceTimersByTimeAsync(0)
  expect(read()).toBe('星空')
  choice.dispatch({ kind: 'original' })
  choice.dispatch({ kind: 'auto' })
  expect(send).toHaveBeenCalledTimes(2)
  expect(read()).toBe('星空')
  await finish()
  expect(read()).toBe('Stars')
})
