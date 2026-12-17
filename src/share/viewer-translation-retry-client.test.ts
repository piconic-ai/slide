import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerTranslation } from './viewer-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'
import * as streams from './viewer-translation-stream-client'

const endpoint = '/api/public/translations/owner/talk'
const caps = { maxSentences: 20, maxSentenceChars: 50, maxTotalChars: 500 }
const sky = ['空']
const sea = ['海']

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function viewer() {
  vi.useFakeTimers()
  const frames: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => frames.push(fn))
  vi.stubGlobal('cancelAnimationFrame', () => frames.splice(0))
  const fetch = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(null, { status: 429 }),
  )
  vi.stubGlobal('fetch', fetch)
  const close = new AbortController()
  const source = createTranslationSource(endpoint, 'en', {
    caps,
    signal: close.signal,
  })
  async function paint() {
    for (const fn of frames.splice(0)) fn()
    await vi.advanceTimersByTimeAsync(0)
  }
  return { source, fetch, paint, close }
}

function main(source: ReturnType<typeof createTranslationSource>) {
  const origin = 'https://slides.example'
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
  const controls = watchViewerTranslation(frame, {
    choice,
    source,
    stream: true,
    target: 'en',
    label: 'Translated',
    caps,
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
  function turn(page: number) {
    report({ type: 'slide:page', page })
    const id = post.mock.lastCall![0].id
    report({ type: 'slide:text', id, page, texts: page === 1 ? sky : sea })
  }
  return { choice, controls, turn }
}

test('F50-AC228: Given a failed first page, When the main viewer repeats its notice, returns and reselects translation, Then only the return and reselection each retry once', async () => {
  const { source, fetch, paint, close } = viewer()
  // Earlier visits from another frame put the shared history ahead of main.
  for (let i = 0; i < 3; i++) source.visit(sky, true)
  const { choice, controls, turn } = main(source)
  const other = () => source.page(3, sky, 'visible', { normalized: sky })
  const sent = () =>
    fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)).pages)

  turn(1)
  await paint()
  expect(fetch).toHaveBeenCalledOnce()
  turn(1)
  const firstMount = other()
  await paint()
  expect(fetch).toHaveBeenCalledOnce()
  expect(await firstMount).toBeNull()

  turn(2)
  await paint()
  turn(1)
  await paint()
  expect(sent()).toEqual([
    [{ page: 1, texts: sky }],
    [{ page: 2, texts: sea }],
    [{ page: 1, texts: sky }],
  ])
  turn(1)
  await paint()
  expect(fetch).toHaveBeenCalledTimes(3)

  controls.showOriginal()
  choice.dispatch({ kind: 'auto' })
  controls.resume()
  turn(1)
  const shared = other()
  await paint()
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(sent().at(-1)).toEqual([{ page: 1, texts: sky }])
  expect(await shared).toBeNull()
  turn(1)
  await paint()
  expect(fetch).toHaveBeenCalledTimes(4)
  controls.dispose()
  close.abort()
})

test('F50-AC76: Given a cached legacy translation and a pending stream, When a frame requests the same originals, Then it receives the cached answer without joining', async () => {
  const pages = streams.createPageStream(endpoint, 'en', caps)
  vi.spyOn(streams, 'createPageStream').mockReturnValueOnce(pages)
  const join = vi.spyOn(pages, 'joinPending')
  const { source, fetch, paint, close } = viewer()
  fetch.mockResolvedValueOnce(
    Response.json({ translated: true, texts: ['Sky'] }),
  )
  const cached = await source.get(sky)
  expect(cached).toEqual(['Sky'])
  const pending = pages.request(JSON.stringify(sky), sky, 1)
  const gate = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(gate.promise)
  await paint()
  expect(fetch).toHaveBeenCalledTimes(2)
  const result = source.page(2, sky, 'visible', { normalized: sky })
  expect(join).not.toHaveBeenCalled()
  expect(await result).toBe(cached)
  gate.resolve(new Response(null, { status: 429 }))
  expect(await pending).toBeNull()
  close.abort()
})
