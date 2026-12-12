import { afterEach, expect, test, vi } from 'vitest'
import { watchViewerTranslation } from './viewer-translation-client'

afterEach(() => vi.unstubAllGlobals())

const origin = 'https://slides.example'
const endpoint = '/api/translation'
const texts = ['こんにちは']
const translated = ['Hello']

function view() {
  const window = new EventTarget()
  const postMessage = vi.fn()
  const frame = {
    src: 'https://viewer.example/frame',
    dataset: { origin },
    isConnected: true,
    contentWindow: { postMessage },
  }
  const json = vi.fn(async (): Promise<unknown> => ({
    translated: true,
    texts: translated,
  }))
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => ({
    ok: true,
    json,
  }))
  const onShown = vi.fn()
  let sequence = 0
  vi.stubGlobal('window', window)
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('crypto', { randomUUID: () => 'request-' + ++sequence })
  const { dispose } = watchViewerTranslation(
    frame as unknown as HTMLIFrameElement,
    {
      endpoint,
      target: 'en',
      caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
      onShown,
    },
  )
  const report = (data: unknown, overrides = {}) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
        ...overrides,
      }),
    )
  const page = (page = 2) => report({ type: 'slide:page', page })
  const answer = (sentences = texts, id = 'request-1') =>
    report({ type: 'slide:text', page: 2, id, texts: sentences })
  const shown = (id = 'request-1') => report({ type: 'slide:translated', id })
  return {
    postMessage,
    fetch,
    json,
    onShown,
    report,
    page,
    answer,
    shown,
    dispose,
  }
}

test("F50-AC7: Given the slides tell their page, When the message arrives, Then the frame is asked for its text, with a fresh id, at the frame's own origin", () => {
  const v = view()
  v.page()
  v.page()
  expect(v.postMessage.mock.calls).toEqual([
    [{ type: 'slide:page-request' }, origin],
    [{ type: 'slide:text-request', id: 'request-1' }, origin],
    [{ type: 'slide:text-request', id: 'request-2' }, origin],
  ])
})

test("F50-AC7: Given the frame answers with the page's sentences, When the answer arrives, Then they are posted to the endpoint with the reader's language, as JSON", () => {
  const v = view()
  v.page()
  v.answer()
  expect(v.fetch).toHaveBeenCalledTimes(1)
  const [url, init] = v.fetch.mock.calls[0]!
  expect(url).toBe(endpoint)
  expect(init.method).toBe('POST')
  expect(new Headers(init.headers).get('content-type')).toBe('application/json')
  expect(JSON.parse(String(init.body))).toEqual({ target: 'en', texts })
})

test("F50-AC7: Given the service translated, When its answer arrives, Then the texts are handed to the frame with the id of the request, at the frame's own origin", async () => {
  const v = view()
  v.page()
  v.answer()
  await vi.waitFor(() =>
    expect(v.postMessage).toHaveBeenCalledWith(
      { type: 'slide:translation', id: 'request-1', texts: translated },
      origin,
    ),
  )
  expect(v.onShown).not.toHaveBeenCalled()
})

test('F50-AC9: Given the frame says the translation is on screen, When the message arrives, Then the notice is told to show', () => {
  const v = view()
  v.page()
  v.shown()
  expect(v.onShown.mock.calls).toEqual([[true]])
})

test('F50-AC9: Given a translated page, When the slides tell another page, Then the notice is told to hide until that page is translated too', () => {
  const v = view()
  v.page()
  v.shown()
  v.page(3)
  v.shown()
  expect(v.onShown.mock.calls).toEqual([[true], [false]])
  v.shown('request-2')
  expect(v.onShown).toHaveBeenLastCalledWith(true)
})

test("F50-AC8: Given the slides told page 2 and nothing else, When everything has answered, Then one page's sentences were asked for and sent", async () => {
  const v = view()
  v.page()
  v.answer()
  await vi.waitFor(() =>
    expect(v.postMessage).toHaveBeenCalledWith(
      { type: 'slide:translation', id: 'request-1', texts: translated },
      origin,
    ),
  )
  v.shown()
  expect(v.postMessage).toHaveBeenCalledTimes(3)
  expect(v.fetch).toHaveBeenCalledOnce()
})

test.each(['offline', 'http error', 'declined', 'invalid JSON', 'wrong count'])(
  'F50-AC18: Given the service cannot be reached, answers with an error, or answers that it did not translate, When that happens (%s), Then nothing is handed to the frame and the notice never shows',
  async (failure) => {
    const v = view()
    if (failure === 'offline')
      v.fetch.mockRejectedValueOnce(new Error('offline'))
    if (failure === 'http error')
      v.fetch.mockResolvedValueOnce({ ok: false, json: v.json })
    if (failure === 'declined')
      v.json.mockResolvedValueOnce({ translated: false })
    if (failure === 'invalid JSON')
      v.json.mockRejectedValueOnce(new SyntaxError())
    if (failure === 'wrong count')
      v.json.mockResolvedValueOnce({ translated: true, texts: [] })
    v.page()
    v.answer()
    await Promise.allSettled([v.fetch.mock.results[0]!.value])
    if (v.json.mock.results.length)
      await Promise.allSettled([v.json.mock.results[0]!.value])
    expect(v.postMessage).toHaveBeenCalledTimes(2)
    expect(v.onShown).not.toHaveBeenCalled()
  },
)

test('F50-AC20: Given the frame answers with more than the caps allow, When the answer arrives, Then nothing is sent to the service', () => {
  const v = view()
  v.page()
  v.answer([...texts, ...texts])
  expect(v.fetch).not.toHaveBeenCalled()
})

test('Given a message from another window, or from another origin, When it arrives, Then nothing is asked for or sent', () => {
  const v = view()
  for (const overrides of [
    { source: {} },
    { origin: 'https://other.example' },
  ]) {
    v.report({ type: 'slide:page', page: 2 }, overrides)
  }
  expect(v.postMessage).toHaveBeenCalledTimes(1)
  v.page()
  for (const overrides of [
    { source: {} },
    { origin: 'https://other.example' },
  ]) {
    v.report({ type: 'slide:text', id: 'request-1', page: 2, texts }, overrides)
  }
  expect(v.fetch).not.toHaveBeenCalled()
})

test('Given the reader turned the page while the service was answering, When the answer arrives, Then the translation of the earlier page is not handed over', async () => {
  const v = view()
  v.page()
  v.answer()
  v.page(3)
  await v.fetch.mock.results[0]!.value
  if (v.json.mock.results.length) await v.json.mock.results[0]!.value
  expect(v.postMessage).toHaveBeenCalledTimes(3)
})

test('Given a frame answer with an id that was not asked, When it arrives, Then nothing is sent to the service', () => {
  const v = view()
  v.page()
  v.answer(texts, 'unknown')
  expect(v.fetch).not.toHaveBeenCalled()
})

test('Given the watch was disposed, When the slides tell a page, Then nothing is asked for', () => {
  const v = view()
  v.dispose()
  v.page()
  expect(v.postMessage).toHaveBeenCalledTimes(1)
})
