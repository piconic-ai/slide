import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerTranslation } from './viewer-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => vi.unstubAllGlobals())

const origin = 'https://slides.example'
const endpoint = '/api/translation'
const texts = ['こんにちは']
const translated = ['Hello']
const label = 'Automatically translated'

function view(paused = () => false, held = false) {
  const window = new EventTarget()
  const postMessage = vi.fn()
  const doc = Object.assign(new EventTarget(), {
    fullscreenElement: null as unknown,
    documentElement: { classList: { contains: () => false } },
  })
  let pseudo = false
  let notify = () => {}
  vi.stubGlobal('document', doc)
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        notify = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  const marks = new Set(held ? ['data-translation-hold'] : [])
  const frameListeners = new Map<string, (event: unknown) => void>()
  const frame = {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      frameListeners.set(type, listener)
    },
    hasAttribute: (name: string) =>
      (pseudo && name === 'data-pseudo-fullscreen') || marks.has(name),
    toggleAttribute: (name: string, force: boolean) => {
      if (force) marks.add(name)
      else marks.delete(name)
      return force
    },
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
  const onWaiting = vi.fn()
  const onTranslating = vi.fn()
  let sequence = 0
  vi.stubGlobal('window', window)
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('crypto', { randomUUID: () => 'request-' + ++sequence })
  const { dispose, showOriginal, resume } = watchViewerTranslation(
    frame as unknown as HTMLIFrameElement,
    {
      choice: createTranslationChoice(),
      source: createTranslationSource(endpoint, 'en'),
      label,
      target: 'en',
      caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
      onShown,
      onWaiting,
      onTranslating,
      paused,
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
    held: () => marks.has('data-translation-hold'),
    turned: () => marks.has('data-translation-turned'),
    released: () =>
      postMessage.mock.calls.filter(
        ([message]) => message.type === 'slide:translation-release',
      ).length,
    animationEnd: (animationName = 'translation-hold-release') =>
      frameListeners.get('animationend')?.({ animationName }),
    fullscreen(active: boolean) {
      doc.fullscreenElement = active ? frame : null
      doc.dispatchEvent(new Event('fullscreenchange'))
    },
    addPseudo() {
      pseudo = true
      notify()
    },
    labels: () =>
      postMessage.mock.calls.filter(
        ([message]) => message.type === 'slide:translation-label',
      ),
    postMessage,
    fetch,
    json,
    onShown,
    onWaiting,
    onTranslating,
    report,
    page,
    answer,
    shown,
    dispose,
    showOriginal,
    resume,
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

test('F50-AC266: Given the frame says the translation is on screen, When the message arrives, Then the notice is told to show', () => {
  const v = view()
  v.page()
  v.shown()
  expect(v.onShown.mock.calls).toEqual([[true]])
})

test('F50-AC35: Given a translated page, When the slides tell another page, Then the notice is not told to hide, and the slides are not told to release', () => {
  const v = view()
  v.page()
  v.shown()
  v.page(3)
  expect(v.onShown.mock.calls).toEqual([[true]])
  expect(v.released()).toBe(0)
  v.shown('request-2')
  expect(v.onShown.mock.calls).toEqual([[true], [true]])
})

test('F50-AC42: Given a page waits for its translation, When the translation is on screen, Then the notice is told that the wait began and then that it ended', () => {
  const v = view()
  v.page()
  expect(v.onWaiting.mock.calls).toEqual([[true]])
  v.shown()
  expect(v.onWaiting.mock.calls).toEqual([[true], [false]])
})

test('F50-AC42: Given a translation that never comes on screen, When the hold lets go by itself, Then the notice stops waiting', () => {
  const v = view()
  v.page()
  expect(v.onWaiting.mock.calls).toEqual([[true]])
  v.animationEnd()
  expect(v.onWaiting.mock.calls).toEqual([[true], [false]])
})

test('F50-AC45: Given an answer that is still on its way, When the hold lets go by itself, Then the notice stops waiting but the translation is still told as under way until it is on screen', () => {
  const v = view()
  v.page()
  expect(v.onTranslating.mock.calls).toEqual([[true]])
  v.animationEnd()
  expect(v.onWaiting.mock.calls).toEqual([[true], [false]])
  expect(v.onTranslating.mock.calls).toEqual([[true]])
  v.shown()
  expect(v.onTranslating.mock.calls).toEqual([[true], [false]])
})

test('F50-AC42: Given a translated page, When the slides tell the same page again, Then the notice is not told to wait', () => {
  const v = view()
  v.page()
  v.shown()
  v.onWaiting.mockClear()
  v.page()
  expect(v.onWaiting).not.toHaveBeenCalled()
})

test('F50-AC36: Given the first translation and then a translation of another page, When each is on screen, Then only the second marks the frame as turned', () => {
  const v = view()
  v.page()
  v.shown()
  expect(v.turned()).toBe(false)
  v.page(3)
  v.shown('request-2')
  expect(v.turned()).toBe(true)
})

test('F50-AC35: Given a page with nothing to translate, When the frame answers, Then the slides are told that no translation will come, and the notice stops waiting', () => {
  const v = view()
  v.page()
  v.answer(['2024'])
  expect(v.released()).toBe(1)
  expect(v.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translation-release' },
    origin,
  )
  expect(v.onWaiting).toHaveBeenLastCalledWith(false)
})

test('F50-AC35: Given the frame answers with more than the caps allow, When the answer arrives, Then the slides are told that no translation will come', () => {
  const v = view()
  v.page()
  v.answer(['こんにちは', 'さようなら'])
  expect(v.released()).toBe(1)
})

test('F50-AC35: Given a translated page and a second page without translation, When the frame answers for the second, Then the slides are released and the notice hides', () => {
  const v = view()
  v.page()
  v.shown()
  v.page(3)
  v.report({ type: 'slide:text', page: 3, id: 'request-2', texts: ['2024'] })
  expect(v.released()).toBe(1)
  expect(v.onShown).toHaveBeenLastCalledWith(false)
})

test('F50-AC35: Given an answer for a page the reader has left, When it arrives, Then the slides are not released for it', () => {
  const v = view()
  v.page()
  v.page(3)
  v.report({ type: 'slide:text', page: 2, id: 'request-1', texts: ['2024'] })
  expect(v.released()).toBe(0)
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
    // The page is given up a few steps after the answer: wait for the outcome.
    await vi.waitFor(() => expect(v.released()).toBe(1))
    expect(v.postMessage).toHaveBeenCalledTimes(3)
    expect(v.onShown).not.toHaveBeenCalledWith(true)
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

test('F50-AC38: Given a translated page, When the reader asks for the original language, Then the frame is told to show every page as it was, at its own origin, and the notice hides', () => {
  const v = view()
  v.page()
  v.shown()
  v.showOriginal()
  expect(v.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    origin,
  )
  expect(v.onShown.mock.calls).toEqual([[true], [false]])
})

test('F50-AC38: Given the reader asked for the original language, When the slides tell another page, Then nothing is asked for and nothing is sent', () => {
  const v = view()
  v.page()
  v.showOriginal()
  v.postMessage.mockClear()
  v.page(3)
  v.answer()
  expect(v.postMessage).not.toHaveBeenCalled()
  expect(v.fetch).not.toHaveBeenCalled()
})

test('F50-AC38: Given the reader asked for the original language while the service was answering, When the answer arrives, Then no translation is handed to the frame', async () => {
  const v = view()
  v.page()
  v.answer()
  v.showOriginal()
  await v.fetch.mock.results[0]!.value
  await v.json.mock.results[0]!.value
  expect(v.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    origin,
  )
})

test('F50-AC90: Given the reader reads in the vertical screen, When the slides tell a page, Then nothing is asked for, and once the screen is closed the next page told is asked for', () => {
  let paused = true
  const v = view(() => paused)
  v.page()
  expect(v.postMessage).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'slide:text-request' }),
    origin,
  )
  // The slides are told to show the page as it is: the vertical screen asks for no translation.
  expect(v.released()).toBe(1)
  paused = false
  v.page(3)
  expect(v.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:text-request', id: 'request-1' },
    origin,
  )
})

test('Given a page translated before, When the slides tell it again, Then its sentences are asked for again, the service is not, and the same texts are handed over', async () => {
  const v = view()
  v.page()
  v.answer()
  await vi.waitFor(() =>
    expect(v.postMessage).toHaveBeenLastCalledWith(
      { type: 'slide:translation', id: 'request-1', texts: translated },
      origin,
    ),
  )
  v.page()
  expect(v.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:text-request', id: 'request-2' },
    origin,
  )
  v.answer(texts, 'request-2')
  await vi.waitFor(() =>
    expect(v.postMessage).toHaveBeenLastCalledWith(
      { type: 'slide:translation', id: 'request-2', texts: translated },
      origin,
    ),
  )
  expect(v.fetch).toHaveBeenCalledOnce()
})

test('Given a page the service did not translate, When the slides tell it again, Then the service is not asked again', async () => {
  const v = view()
  v.json.mockResolvedValueOnce({ translated: false })
  v.page()
  v.answer()
  await v.fetch.mock.results[0]!.value
  await v.json.mock.results[0]!.value
  // The answer is remembered a few steps after it arrives: wait for the first give-up.
  await vi.waitFor(() => expect(v.released()).toBe(1))
  v.page()
  v.answer(texts, 'request-2')
  expect(v.fetch).toHaveBeenCalledOnce()
  expect(v.postMessage).toHaveBeenCalledTimes(5)
  expect(v.released()).toBe(2)
})

test.each(['offline', 'http error'])(
  'Given the service could not be reached for a page, When the slides tell it again, Then the service is asked again (%s)',
  async (failure) => {
    const v = view()
    if (failure === 'offline')
      v.fetch.mockRejectedValueOnce(new Error('offline'))
    else v.fetch.mockResolvedValueOnce({ ok: false, json: v.json })
    v.page()
    v.answer()
    await Promise.allSettled([v.fetch.mock.results[0]!.value])
    v.page()
    v.answer(texts, 'request-2')
    expect(v.fetch).toHaveBeenCalledTimes(2)
  },
)

test("F50-AC90: Given the vertical screen was opened and closed, When the reader resumes, Then the slides are asked to tell their page again, at the frame's own origin", () => {
  const v = view()
  v.postMessage.mockClear()
  v.resume()
  expect(v.postMessage.mock.calls).toEqual([
    [{ type: 'slide:page-request' }, origin],
  ])
})

test('F50-AC38: Given the reader asked for the original language, When the reader resumes, Then the slides are not asked for anything', () => {
  const v = view()
  v.showOriginal()
  v.postMessage.mockClear()
  v.resume()
  expect(v.postMessage).not.toHaveBeenCalled()
})

test('F50-AC90: Given the reader opened the vertical screen while the service was answering, When the answer arrives, Then no translation is handed to the frame', async () => {
  let paused = false
  const v = view(() => paused)
  v.page()
  v.answer()
  paused = true
  await vi.waitFor(() => expect(v.json).toHaveBeenCalled())
  await vi.waitFor(() => expect(v.fetch).toHaveBeenCalledTimes(1))
  expect(v.postMessage).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'slide:translation' }),
    origin,
  )
})

test('F50-AC266: Given a translated page, When the slides tell the same page again, Then the notice stays', () => {
  const v = view()
  v.page()
  v.shown()
  v.page()
  expect(v.onShown.mock.calls).toEqual([[true]])
})

test('Given the watch was disposed while the service was answering, When the answer arrives, Then no translation is handed to the frame', async () => {
  const v = view()
  v.page()
  v.answer()
  v.dispose()
  await vi.waitFor(() => expect(v.json).toHaveBeenCalled())
  expect(v.postMessage).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'slide:translation' }),
    origin,
  )
})

test('F50-AC90: Given the reader opened the vertical screen after the slides were asked, When the sentences arrive, Then nothing is sent to the service', () => {
  let paused = false
  const v = view(() => paused)
  v.page()
  paused = true
  v.answer()
  expect(v.fetch).not.toHaveBeenCalled()
})

const labelCall = (text: string | null) => [
  { type: 'slide:translation-label', text },
  origin,
]

test('F50-AC40: Given a windowed page, When translated, Then no label is sent', () => {
  const v = view()
  v.page()
  v.shown()
  expect(v.labels()).toEqual([])
})

test('F50-AC40: Given a translated page, When entering fullscreen, Then the label is sent once', () => {
  const v = view()
  v.page()
  v.shown()
  v.fullscreen(true)
  expect(v.labels()).toEqual([labelCall(label)])
})

test('F50-AC40: Given a fullscreen translation, When leaving fullscreen, Then the label clears', () => {
  const v = view()
  v.page()
  v.shown()
  v.fullscreen(true)
  v.fullscreen(false)
  expect(v.labels()).toEqual([labelCall(label), labelCall(null)])
})

test('F50-AC40: Given a fullscreen translation, When changing pages, Then the label clears until the new translation appears', () => {
  const v = view()
  v.fullscreen(true)
  v.page()
  v.shown()
  v.page(3)
  expect(v.labels()).toEqual([labelCall(label), labelCall(null)])
  v.shown('request-2')
  expect(v.labels()).toEqual([
    labelCall(label),
    labelCall(null),
    labelCall(label),
  ])
})

test('F50-AC40: Given a fullscreen translation, When restoring the original, Then the label clears and stays hidden', () => {
  const v = view()
  v.fullscreen(true)
  v.page()
  v.shown()
  v.showOriginal()
  expect(v.labels()).toEqual([labelCall(label), labelCall(null)])
  v.postMessage.mockClear()
  v.page(3)
  expect(v.postMessage).not.toHaveBeenCalled()
})

test('F50-AC40: Given an untranslated page, When entering fullscreen, Then no label is sent', () => {
  const v = view()
  v.fullscreen(true)
  expect(v.labels()).toEqual([])
})

test('F50-AC40: Given a browser fullscreen, When the pseudo fullscreen is added too, Then the label is sent only once', () => {
  const v = view()
  v.page()
  v.shown()
  v.fullscreen(true)
  v.addPseudo()
  expect(v.labels()).toEqual([labelCall(label)])
})

test('F50-AC40: Given a fullscreen translation, When the slides document is made again and reports the same page translated, Then the label is sent again', () => {
  const v = view()
  v.page()
  v.shown()
  v.fullscreen(true)
  v.page()
  v.shown('request-2')
  expect(v.labels()).toEqual([labelCall(label), labelCall(label)])
})

test('F50-AC40: Given a disposed translated view, When entering fullscreen, Then no label is sent', () => {
  const v = view()
  v.page()
  v.shown()
  v.dispose()
  v.fullscreen(true)
  expect(v.labels()).toEqual([])
})

test('F50-AC33: Given the frame is held, When the slides tell their page and the translation is not on screen yet, Then the frame stays held', () => {
  const v = view(() => false, true)
  v.page()
  v.answer()
  expect(v.held()).toBe(true)
})

test('F50-AC33: Given the frame is held, When the slides say the translation is on screen, Then the frame is let go', () => {
  const v = view(() => false, true)
  v.page()
  v.answer()
  v.shown()
  expect(v.held()).toBe(false)
})

test('F50-AC33: Given a translated page, When the slides tell another page, Then the frame is held again until that page is translated too', () => {
  const v = view(() => false, true)
  v.page()
  v.shown()
  expect(v.held()).toBe(false)
  v.page(3)
  expect(v.held()).toBe(true)
  v.shown('request-2')
  expect(v.held()).toBe(false)
})

test('F50-AC33: Given the frame is held, When the page has nothing to translate, Then the frame is let go without asking the service, and the next page is held again', () => {
  const v = view(() => false, true)
  v.page()
  v.answer(['2024'])
  expect(v.held()).toBe(false)
  expect(v.fetch).not.toHaveBeenCalled()
  v.page(3)
  expect(v.held()).toBe(true)
})

test('F50-AC33: Given a translated page, When the slides tell the same page again, Then the frame is not held again', () => {
  const v = view(() => false, true)
  v.page()
  v.shown()
  v.page()
  expect(v.held()).toBe(false)
})

test('F50-AC33: Given the style sheet let go of the darkness by itself, When the animation ends, Then the mark goes too and the next page is held from the start', () => {
  const v = view(() => false, true)
  v.page()
  v.animationEnd('another-animation')
  expect(v.held()).toBe(true)
  v.animationEnd()
  expect(v.held()).toBe(false)
  v.page(3)
  expect(v.held()).toBe(true)
})

test.each(['offline', 'http error', 'declined', 'invalid JSON', 'wrong count'])(
  'F50-AC33: Given the frame is held, When the page cannot be translated (%s), Then the frame is let go and the next pages are not held',
  async (failure) => {
    const v = view(() => false, true)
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
    await vi.waitFor(() => expect(v.held()).toBe(false))
    v.page(3)
    expect(v.held()).toBe(false)
  },
)

test('F50-AC33: Given a held frame, When the reader chooses the original language, Then the frame is let go and later pages are not held', () => {
  const v = view(() => false, true)
  v.page()
  v.showOriginal()
  expect(v.held()).toBe(false)
  v.page(3)
  expect(v.held()).toBe(false)
})

test('F50-AC33: Given a frame that was not marked, When the slides tell their pages, Then the frame is never held', () => {
  const v = view()
  v.page()
  v.answer()
  expect(v.held()).toBe(false)
  v.page(3)
  expect(v.held()).toBe(false)
})

test('F50-AC33: Given the vertical screen is open, When a page is told, Then the frame is let go', () => {
  const v = view(() => true, true)
  v.page()
  expect(v.held()).toBe(false)
})

test('F50-AC33: Given a page that is answered while the vertical screen is open, When the answer arrives, Then the frame is let go and the service is not asked', () => {
  let open = false
  const v = view(() => open, true)
  v.page()
  open = true
  v.answer()
  expect(v.held()).toBe(false)
  expect(v.fetch).not.toHaveBeenCalled()
})
