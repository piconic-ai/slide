import { afterEach, expect, test, vi } from 'vitest'
import { createTranslationChoice } from './translation-choice-client'
import { watchViewerTranslation } from './viewer-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const origin = 'https://slides.example'
const endpoint = '/api/translation'

type Reply = { translated: boolean; texts?: string[] }
const done = (text: string): Reply => ({ translated: true, texts: [text] })

/** The viewer watching a frame; the service answers when the test lets it. */
function watch(options: { paused?: () => boolean; target?: 'en' | 'ja' } = {}) {
  const window = new EventTarget()
  const postMessage = vi.fn()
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
  const frame = {
    addEventListener: () => {},
    hasAttribute: () => false,
    toggleAttribute: () => false,
    src: 'https://viewer.example/frame',
    dataset: { origin },
    isConnected: true,
    contentWindow: { postMessage },
  }
  const answers: ((reply: Reply | 'fail') => void)[] = []
  const fetch = vi.fn(
    (_url: string, _init: RequestInit) =>
      new Promise<unknown>((resolve, reject) => {
        answers.push((reply) =>
          reply === 'fail'
            ? reject(new Error('offline'))
            : resolve({ ok: true, json: async () => reply }),
        )
      }),
  )
  let sequence = 0
  vi.stubGlobal('window', window)
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('crypto', { randomUUID: () => 'id-' + ++sequence })
  const target = options.target ?? 'en'
  const controls = watchViewerTranslation(
    frame as unknown as HTMLIFrameElement,
    {
      choice: createTranslationChoice(),
      source: createTranslationSource(endpoint, target),
      label: 'Automatically translated',
      target,
      caps: { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 40 },
      onShown: () => {},
      paused: options.paused ?? (() => false),
    },
  )
  const report = (data: unknown, source: unknown = frame.contentWindow) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), { origin, source, data }),
    )
  const sent = (type: string) =>
    postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === type)
  // The requests for another page's text: what the viewer asks ahead.
  const aheadAsks = () =>
    sent('slide:text-request').filter((message) => 'page' in message)
  const bodies = () =>
    fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)).texts)
  // The page on screen: told, asked for, answered, and shown translated.
  const readPage = async (page: number, texts: string[], total = 5) => {
    report({ type: 'slide:page', page, total })
    const asked = sent('slide:text-request').filter((m) => !('page' in m))
    const id = asked[asked.length - 1].id
    report({ type: 'slide:text', id, page, texts })
    return id as string
  }
  const shown = (id: string) => report({ type: 'slide:translated', id })
  const answerAhead = async (page: number, texts: string[]) => {
    const asks = aheadAsks().filter((message) => message.page === page)
    report({ type: 'slide:text', id: asks[asks.length - 1].id, page, texts })
    await flush()
  }
  const flush = async () => {
    for (let turn = 0; turn < 20; turn++) await Promise.resolve()
  }
  // The page on screen, translated and shown; the bookkeeping starts afresh after it.
  const translatedPage = async (page: number, texts: string[], total = 5) => {
    const id = await readPage(page, texts, total)
    answers[answers.length - 1]!(done('shown'))
    await flush()
    shown(id)
    fetch.mockClear()
    answers.length = 0
    return id
  }
  return {
    ...controls,
    postMessage,
    fetch,
    answers,
    report,
    sent,
    aheadAsks,
    bodies,
    readPage,
    translatedPage,
    shown,
    answerAhead,
    flush,
  }
}

test('F50-AC60: Given the page on screen is translated, When the slides say so, Then the frame is asked for the text of the next page, with its page, a fresh id and the frame origin, and of no further page yet', async () => {
  const v = watch()
  const id = await v.readPage(2, ['二'])
  expect(v.aheadAsks()).toEqual([])
  v.answers[0]!(done('Two'))
  await v.flush()
  v.shown(id)
  expect(v.aheadAsks()).toEqual([
    { type: 'slide:text-request', id: 'id-2', page: 3 },
  ])
  expect(v.postMessage.mock.calls.at(-1)?.[1]).toBe(origin)
})

test('F50-AC60: Given the next page was asked for, When the slides answer, Then its sentences are posted to the endpoint as for any page, and the page after it is asked for without waiting for the translation', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  expect(v.bodies()).toEqual([['三']])
  // A page ahead is sent at low priority, so the page on screen is not kept waiting.
  expect(v.fetch.mock.calls[0]?.[1]).toMatchObject({ priority: 'low' })
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4])
  await v.answerAhead(4, ['四'])
  v.answers[0]!(done('Three'))
  v.answers[1]!(done('Four'))
  await v.flush()
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4])
})

test('F50-AC60: Given both pages ahead were answered by the slides, When the service has answered for neither, Then both translations are being asked for at once', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  await v.answerAhead(4, ['四'])
  expect(v.bodies()).toEqual([['三'], ['四']])
  expect(v.answers).toHaveLength(2)
})

test('F50-AC63: Given the page on screen is not translated yet, When its sentences were answered, Then no page ahead is asked for', async () => {
  const v = watch()
  await v.readPage(2, ['二'])
  expect(v.aheadAsks()).toEqual([])
})

test('F50-AC63: Given the page on screen is not translated, When the service fails for it, Then no page ahead is asked for', async () => {
  const v = watch()
  await v.readPage(2, ['二'])
  v.answers[0]!('fail')
  await v.flush()
  expect(v.aheadAsks()).toEqual([])
})

test('F50-AC60: Given the page on screen has nothing to translate, When the slides answer, Then the pages ahead are asked for without waiting for a translation', async () => {
  const v = watch()
  await v.readPage(2, ['42'])
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3])
})

test('F50-AC60: Given the page on screen is the last, When it is translated, Then no page is asked for', async () => {
  const v = watch()
  await v.translatedPage(5, ['五'])
  expect(v.aheadAsks()).toEqual([])
})

test('F50-AC65: Given slides that tell no total, When the page on screen is translated, Then no page is asked for', async () => {
  const v = watch()
  v.report({ type: 'slide:page', page: 2 })
  const id = v.sent('slide:text-request').at(-1)!.id
  v.report({ type: 'slide:text', id, page: 2, texts: ['二'] })
  v.shown(id)
  expect(v.aheadAsks()).toEqual([])
})

test('F50-AC60: Given a page ahead with nothing worth translating, When the slides answer, Then it is passed over to the next page without a request to the service', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['2026'])
  await v.flush()
  expect(v.fetch).toHaveBeenCalledTimes(0)
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4])
})

test('F50-AC61: Given the next page was translated ahead, When the reader turns to it, Then its translation is handed over at once, without another request', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  v.answers[0]!(done('Three'))
  await v.flush()
  const id = await v.readPage(3, ['三'])
  expect(v.fetch).toHaveBeenCalledTimes(1)
  expect(v.sent('slide:translation').filter((m) => m.id === id)).toEqual([
    { type: 'slide:translation', id, texts: ['Three'] },
  ])
})

test('F50-AC62: Given the next page is being translated ahead, When the reader turns to it, Then the service is not asked again, and its answer is handed over once', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  const id = await v.readPage(3, ['三'])
  expect(v.fetch).toHaveBeenCalledTimes(1)
  expect(v.sent('slide:translation').filter((m) => m.id === id)).toEqual([])
  v.answers[0]!(done('Three'))
  await v.flush()
  expect(v.sent('slide:translation').filter((m) => m.id === id)).toEqual([
    { type: 'slide:translation', id, texts: ['Three'] },
  ])
})

test('F50-AC63: Given a page ahead is being translated, When the reader turns to another page, Then its request is not held back by the one ahead', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  await v.readPage(4, ['四'])
  expect(v.bodies()).toEqual([['三'], ['四']])
})

test.each([
  ['the service made none', { translated: false }],
  ['the service failed', 'fail'],
] as const)(
  'F50-AC63: Given %s for a page ahead, When it is answered, Then the page on screen stays as it is and nothing is sent to the frame for it',
  async (_, reply) => {
    const v = watch()
    await v.translatedPage(2, ['二'])
    await v.answerAhead(3, ['三'])
    v.answers[0]!(reply)
    await v.flush()
    expect(v.sent('slide:translation')).toHaveLength(1)
    expect(v.sent('slide:translated')).toHaveLength(0)
  },
)

test('F50-AC63: Given the service made no translation for a page ahead, When the reader turns to it, Then the service is asked for it again', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  v.answers[0]!({ translated: false })
  await v.flush()
  await v.readPage(3, ['三'])
  expect(v.bodies()).toEqual([['三'], ['三']])
})

test('F50-AC64: Given the reader asks for the original language, When the page ahead is answered, Then nothing is sent and no more is asked for', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  v.showOriginal()
  await v.answerAhead(3, ['三'])
  await v.flush()
  expect(v.fetch).toHaveBeenCalledTimes(0)
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3])
})

test('F50-AC64: Given the vertical screen is opened while a page ahead is being translated, When the frame answers for the page after it, Then it is not sent, and after the screen closes the page told again starts the work anew', async () => {
  let paused = false
  const v = watch({ paused: () => paused })
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  paused = true
  v.answers[0]!(done('Three'))
  await v.answerAhead(4, ['四'])
  expect(v.bodies()).toEqual([['三']])
  paused = false
  v.shown(await v.readPage(2, ['二']))
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4, 3])
})

test('F50-AC64: Given the vertical screen is opened while the frame is asked for the text of a page ahead, When the frame answers, Then nothing is sent to the service', async () => {
  let paused = false
  const v = watch({ paused: () => paused })
  await v.translatedPage(2, ['二'])
  paused = true
  await v.answerAhead(3, ['三'])
  await v.flush()
  expect(v.fetch).toHaveBeenCalledTimes(0)
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3])
})

test('F50-AC64: Given the viewer is disposed, When the slides answer, Then nothing is sent and nothing more is asked for', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  v.dispose()
  await v.answerAhead(3, ['三'])
  await v.flush()
  expect(v.fetch).toHaveBeenCalledTimes(0)
})

test('F50-AC64: Given the reader turns the page while a page ahead is being translated, When the frame answers for the page after it, Then the work for the earlier page sends nothing more', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  await v.answerAhead(3, ['三'])
  await v.readPage(5, ['五'], 5)
  v.answers[0]!(done('Three'))
  await v.answerAhead(4, ['四'])
  expect(v.bodies()).toEqual([['三'], ['五']])
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4])
})

test('Given a page ahead whose answer carries another page, or another id, or comes from another window, When it arrives, Then it is not taken for the answer', async () => {
  const v = watch()
  await v.translatedPage(2, ['二'])
  const id = v.aheadAsks()[0]!.id
  v.report({ type: 'slide:text', id, page: 2, texts: ['二'] })
  v.report({ type: 'slide:text', id: 'other', page: 3, texts: ['三'] })
  v.report({ type: 'slide:text', id, page: 3, texts: ['三'] }, {})
  await v.flush()
  expect(v.fetch).toHaveBeenCalledTimes(0)
})

test('Given the slides never answer for the page ahead, When the time to answer is over, Then the next page is tried', async () => {
  vi.useFakeTimers()
  const v = watch()
  await v.translatedPage(2, ['二'])
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3])
  await vi.advanceTimersByTimeAsync(3000)
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4])
  await vi.advanceTimersByTimeAsync(3000)
  expect(v.aheadAsks().map((m) => m.page)).toEqual([3, 4])
})

test('F50-AC60: Given a reader of Japanese, When the page on screen is translated, Then a page ahead in English is passed over', async () => {
  const v = watch({ target: 'ja' })
  await v.translatedPage(2, ['Two'])
  await v.answerAhead(3, ['Three'])
  expect(v.fetch).toHaveBeenCalledTimes(1)
  v.answers[0]!(done('三'))
  await v.flush()
  await v.answerAhead(4, ['日本語'])
  await v.flush()
  expect(v.fetch).toHaveBeenCalledTimes(1)
})
