import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import {
  type ViewerTranslationOptions,
  watchViewerTranslation,
} from './viewer-translation-client'
import { watchPrefetch } from './viewer-translation-prefetch-client'

vi.mock('./viewer-translation-prefetch-client', { spy: true })

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const origin = 'https://slides.example'
const texts = [' こんにちは  世界 ']

function view(stream: boolean) {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      fullscreenElement: null,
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
  const post = vi.fn()
  const frame = Object.assign(new EventTarget() as HTMLIFrameElement, {
    src: origin + '/deck',
    dataset: { origin },
    contentWindow: { postMessage: post },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const choice = createTranslationChoice()
  const page = vi
    .fn<ViewerTranslationOptions['source']['page']>()
    .mockResolvedValue(null)
  const get = vi.fn(async () => null)
  const controls = watchViewerTranslation(frame, {
    choice,
    source: { answered: () => undefined, page, get },
    stream,
    target: 'en',
    label: 'Translated',
    caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
    paused: () => false,
    onShown: vi.fn(),
  })
  function report(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
      }),
    )
  }
  function turn(number: number) {
    report({ type: 'slide:page', page: number })
    const id = post.mock.lastCall![0].id
    report({ type: 'slide:text', id, page: number, texts })
    return id
  }
  return { choice, controls, page, get, post, turn }
}

test('F50-AC228: Given a failed current page, When it is reported again, revisited or reselected, Then only a new visit or selection advances the retry number', async () => {
  const { choice, controls, page, get, turn } = view(true)
  turn(1)
  expect(page).toHaveBeenCalledWith(1, texts, 'current', {
    normalized: ['こんにちは 世界'],
    visit: 0,
    signal: expect.any(AbortSignal),
  })
  await page.mock.results[0].value
  turn(1)
  controls.pause()
  expect(page.mock.lastCall![3].signal?.aborted).toBe(true)
  controls.resume()
  turn(1)
  turn(2)
  turn(1)
  controls.showOriginal()
  expect(page.mock.lastCall![3].signal?.aborted).toBe(true)
  choice.dispatch({ kind: 'auto' })
  controls.resume()
  turn(1)
  expect(page.mock.calls.map((call) => call[3].visit)).toEqual([
    0, 0, 0, 1, 2, 3,
  ])
  expect(get).not.toHaveBeenCalled()
  expect(watchPrefetch).not.toHaveBeenCalled()
  controls.dispose()
  expect(page.mock.lastCall![3].signal?.aborted).toBe(true)
})

test('F50-AC196: Given a pending translation, When the reader leaves and returns before it arrives, Then only the new request reaches the frame', async () => {
  const { controls, page, post, turn } = view(true)
  const gate = Promise.withResolvers<readonly string[]>()
  page.mockReturnValueOnce(gate.promise)
  const old = turn(1)
  turn(2)
  expect(page.mock.calls[0][3].signal?.aborted).toBe(true)
  page.mockResolvedValueOnce(['Hello'])
  const current = turn(1)
  gate.resolve(['Late'])
  await gate.promise
  expect(post).not.toHaveBeenCalledWith(
    { type: 'slide:translation', id: old, texts: ['Late'] },
    origin,
  )
  expect(post).toHaveBeenCalledWith(
    { type: 'slide:translation', id: current, texts: ['Hello'] },
    origin,
  )
  controls.dispose()
})

test('Given streaming is off, When the current page reports text, Then the viewer uses get and legacy prefetch', () => {
  const { controls, page, get, turn } = view(false)
  turn(1)
  expect(get).toHaveBeenCalledWith(texts)
  expect(page).not.toHaveBeenCalled()
  expect(watchPrefetch).toHaveBeenCalledTimes(1)
  controls.dispose()
})
