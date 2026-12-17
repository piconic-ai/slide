import { afterEach, expect, test, vi } from 'vitest'
import { encodeEvent } from '../translations/stream-events'
import { createTranslationChoice } from './translation-choice-client'
import type { Pending } from './viewer-translation'
import { watchViewerTranslation } from './viewer-translation-client'
import { createTranslationSource } from './viewer-translation-source-client'

const origin = 'https://slides.example'
const caps = { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 }
const texts = (page: number) => ['第' + page + '章']
const answer = ({ id, page }: Pending) => ({ id, page, texts: texts(page) })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function viewer() {
  vi.useFakeTimers()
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
  const frames = new Set<() => void>()
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => {
    frames.add(fn)
    return fn
  })
  const batches: { page: number; texts: string[] }[][] = []
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const pages: (typeof batches)[number] = JSON.parse(String(init.body)).pages
    batches.push(pages)
    const body = pages.map(({ page }) =>
      encodeEvent({
        event: 'page',
        page,
        status: 'translated',
        source: 'ja',
        texts: ['Chapter ' + page],
      }),
    )
    return new Response(body.join('') + encodeEvent({ event: 'done' }), {
      headers: { 'Content-Type': 'text/event-stream' },
    })
  })
  const post = vi.fn()
  const frame = Object.assign(new EventTarget() as HTMLIFrameElement, {
    src: origin + '/deck',
    dataset: { origin },
    contentWindow: { postMessage: post },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const source = createTranslationSource('/translate', 'en', {
    caps,
    signal: new AbortController().signal,
  })
  const page = vi.fn(source.page)
  const onShown = vi.fn()
  const controls = watchViewerTranslation(frame, {
    choice: createTranslationChoice(),
    source: { ...source, page },
    stream: true,
    target: 'en',
    label: 'Translated',
    caps,
    paused: () => false,
    onShown,
  })
  function report(
    data: object,
    from = origin,
    source: Window | null = frame.contentWindow,
  ) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { data, origin: from, source }),
    )
  }
  function turn(number = 1, bounds: object = { total: 3 }) {
    report({ type: 'slide:page', page: number, ...bounds })
    const { id, ahead = [] }: { id: string; ahead?: Pending[] } =
      post.mock.lastCall![0]
    if (ahead.length) expect(post.mock.lastCall![0].basePage).toBe(number)
    const current = {
      type: 'slide:text',
      id,
      page: number,
      texts: texts(number),
    }
    return { current, ahead: ahead.map(answer) }
  }
  function paint() {
    for (const fn of [...frames]) {
      frames.delete(fn)
      fn()
    }
  }
  const translations = () =>
    post.mock.calls
      .map(([m]) => m)
      .filter((m) => m.type === 'slide:translation')
  return {
    report,
    turn,
    paint,
    get posts() {
      return batches.map((pages) => pages.map((p) => p.page))
    },
    batches,
    page,
    onShown,
    controls,
    frame,
    translations,
  }
}

test('F50-AC198 F50-AC61: Given three ready pages, When the first frame is collected and page two opens after translation, Then one current-first POST supplies both views', async () => {
  const v = viewer()
  const { current, ahead } = v.turn()
  v.report({ ...current, ahead: ahead.reverse() })
  v.paint()
  expect(v.posts).toEqual([[1, 2, 3]])
  await Promise.all(v.page.mock.results.map((r) => r.value))
  expect(v.translations()).toHaveLength(1)
  const next = v.turn(2).current
  v.report(next)
  v.paint()
  expect(v.translations().at(-1)).toMatchObject({
    id: next.id,
    texts: ['Chapter 2'],
  })
  expect(v.posts).toHaveLength(1)
  v.controls.dispose()
})

test('F50-AC198: Given short or uncounted decks, When a page is reported, Then only known successors are asked for', () => {
  const v = viewer()
  expect(v.turn(1, {}).ahead).toEqual([])
  expect(v.turn(1, { total: 1 }).ahead).toEqual([])
  expect(v.turn(1, { total: 2 }).ahead.map((q) => q.page)).toEqual([2])
  v.controls.dispose()
})

test('F50-AC199 F50-AC198: Given peitho replies, When one arrives early and one after ACK, Then current goes first and only its ACK changes the display', async () => {
  const v = viewer()
  const { current, ahead } = v.turn(1, { readable: 3 })
  const early = { type: 'slide:text', ...ahead[0] }
  v.report({ ...early, texts: ['偽物'] }, origin, null)
  v.report({ ...early, texts: ['偽物'] }, 'https://other.example')
  v.report({ ...early, page: 3 })
  v.report(early)
  expect(v.page).not.toHaveBeenCalled()
  v.report(current)
  v.paint()
  expect(v.posts).toEqual([[1, 2]])
  expect(v.page.mock.calls[1][1]).toEqual(texts(2))
  await v.page.mock.results[0].value
  v.report({ type: 'slide:translated', id: current.id })
  expect(v.onShown).toHaveBeenCalledWith(true)
  v.report(early)
  v.report({ type: 'slide:text', ...ahead[1] })
  expect(v.page.mock.calls.map(([p]) => p)).toEqual([1, 2, 3])
  expect(v.onShown).toHaveBeenCalledOnce()
  v.controls.dispose()
})

test('F50-AC198: Given mixed-case question IDs, When the frame echoes them, Then both neighbours join the current POST exactly once', () => {
  const v = viewer()
  let sequence = 0
  vi.stubGlobal('crypto', { randomUUID: () => 'Page-' + ++sequence })
  const { current, ahead } = v.turn()
  expect(ahead.map(({ id }) => id)).toEqual(['Page-2', 'Page-3'])
  v.report({ ...current, ahead: [ahead[0]] })
  v.report({ type: 'slide:text', ...ahead[1] })
  v.report({ type: 'slide:text', ...ahead[0], id: 'PAGE-2' })
  expect(v.page.mock.calls.map(([page]) => page)).toEqual([1, 2, 3])
  v.paint()
  expect(v.posts).toEqual([[1, 2, 3]])
  v.controls.dispose()
})

test.each(['showOriginal', 'dispose'] as const)(
  'F50-AC198: Given one queued neighbour and one unanswered question, When %s stops translation, Then the subscription and timer are cancelled and late replies start no work',
  (action) => {
    const v = viewer()
    const baseline = vi.getTimerCount()
    const { current, ahead } = v.turn()
    v.report({ ...current, ahead: [ahead[0]] })
    const [page, , rank, { signal }] = v.page.mock.calls[1]
    expect([page, rank, signal?.aborted]).toEqual([2, 'near', false])
    expect(vi.getTimerCount()).toBe(baseline + 1)
    v.controls[action]()
    expect(signal?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(baseline)
    v.report({ type: 'slide:text', ...ahead[1] })
    expect(v.page).toHaveBeenCalledTimes(2)
    v.paint()
    expect(v.posts).toEqual([])
    if (action === 'showOriginal') v.controls.dispose()
  },
)

test.each(['load', 'pause', 'move', 'timeout', 'src'])(
  'F50-AC198: Given an open question, When %s invalidates it, Then a late neighbour starts no work',
  (action) => {
    const v = viewer()
    const { current, ahead } = v.turn()
    v.report(current)
    if (action === 'load') v.frame.dispatchEvent(new Event('load'))
    if (action === 'src') v.frame.src += '?other'
    if (action === 'move') v.turn(2)
    if (action === 'timeout') vi.advanceTimersByTime(3000)
    if (action === 'pause') v.controls.pause()
    v.report({ type: 'slide:text', ...ahead[0] })
    expect(v.page).toHaveBeenCalledOnce()
    v.controls.dispose()
  },
)

test('F50-AC62: Given queued neighbours, When page two opens before paint, Then its new subscription precedes detachment and page one is dropped', () => {
  const v = viewer()
  const first = v.turn()
  v.report({ ...first.current, ahead: first.ahead })
  const signal = v.page.mock.calls[1][3].signal!
  const detached = vi.fn(() => v.page.mock.lastCall![2])
  signal.addEventListener('abort', detached)
  const next = v.turn(2)
  expect(signal.aborted).toBe(false)
  v.report({ ...next.current, ahead: next.ahead })
  expect(signal.aborted).toBe(true)
  expect(detached).toHaveReturnedWith('current')
  v.paint()
  expect(v.posts).toEqual([[2, 3]])
  v.controls.dispose()
})

test.each([2, 3])(
  'F50-AC62 F50-AC196: Given queued neighbours, When the reader moves to page %i and paint runs before the new text reply, Then only carried pages send and only the current page is applied',
  async (page) => {
    const v = viewer()
    const first = v.turn()
    v.report({ ...first.current, ahead: first.ahead })
    const next = v.turn(page)
    v.paint()
    const carried = page === 2 ? [2, 3] : [3]
    expect(v.batches).toEqual([
      carried.map((page) => ({ page, texts: texts(page) })),
    ])
    v.report({ ...next.current, ahead: next.ahead })
    v.paint()
    await Promise.all(v.page.mock.results.map((r) => r.value))
    expect(v.posts).toHaveLength(1)
    expect(v.translations().map((m) => m.id)).toEqual([next.current.id])
    v.controls.dispose()
  },
)

test('F50-AC62 F50-AC197: Given an oversized third page, When the reader opens the pending second page, Then one POST serves only the valid pages and only page two is applied', async () => {
  const v = viewer()
  const { current, ahead } = v.turn()
  ahead[1].texts = ['山'.repeat(21)]
  v.report({ ...current, ahead })
  v.report({ type: 'slide:text', ...ahead[1], texts: texts(3) })
  v.paint()
  const next = v.turn(2).current
  v.report(next)
  v.paint()
  expect(v.posts).toEqual([[1, 2]])
  await Promise.all(v.page.mock.results.map((r) => r.value))
  expect(v.translations().map((m) => m.id)).toEqual([next.id])
  v.controls.dispose()
})
