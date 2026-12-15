import { afterEach, expect, test, vi } from 'vitest'
import { listenReadingTranslation } from './reading-translation-listen-client'
import { READING_TRANSLATION_POSITION_EVENT } from './viewer-translation-events'
import { HOLD_ATTRIBUTE, HOLD_STARTED } from './viewer-translation-hold'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const origin = 'https://deck.example'

function readingFrame(page: number) {
  const marks = new Set<string>()
  const child = { postMessage: vi.fn() }
  const box = {
    firstElementChild: child,
    getBoundingClientRect: () => ({ top: (page - 1) * 100, height: 100 }),
    querySelector: (): EventTarget => frame,
  }
  const frame = Object.assign(new EventTarget(), {
    src: origin + '/#' + page,
    parentElement: box,
    contentDocument: null as { URL: string } | null,
    contentWindow: child,
    hasAttribute: (name: string) => marks.has(name),
    setAttribute: (name: string) => marks.add(name),
    removeAttribute: (name: string) => marks.delete(name),
  })
  function report(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { source: child, origin, data }),
    )
  }
  return {
    box,
    frame,
    marks,
    post: child.postMessage,
    request(): string {
      report({ type: 'slide:page', page })
      return child.postMessage.mock.lastCall![0].id
    },
    text(id: string, text: string) {
      report({ type: 'slide:text', id, page, texts: [text] })
    },
    confirm(id: string) {
      report({ type: 'slide:translated', id })
    },
  }
}

function setup() {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: '0px' }))
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const events = new EventTarget()
  const frames = Array.from({ length: 6 }, (_, i) => readingFrame(i + 1))
  const column = {
    hasAttribute: () => false,
    scrollTop: 0,
    clientHeight: 100,
    getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: () => frames.map(({ box }) => box),
    contains: (node: unknown) => frames.some(({ frame }) => frame === node),
  } as unknown as HTMLElement
  let allowed = true
  const answer = Promise.withResolvers<readonly string[] | null>()
  const get = vi.fn(() => answer.promise)
  const onShown = vi.fn()
  const controls = listenReadingTranslation(
    events,
    () => column,
    {
      target: 'en',
      caps: { maxSentences: 1, maxSentenceChars: 20, maxTotalChars: 20 },
      source: {
        answered: ([text]) => (text === '既訳' ? ['Cached'] : undefined),
        get,
      },
      onShown,
      allowsTranslation: () => allowed,
      now: () => Date.now(),
    },
    true,
  )
  return {
    frames,
    get,
    answer,
    onShown,
    dispose: controls.dispose,
    original() {
      allowed = false
      controls.stop()
    },
    auto(expected = true) {
      allowed = true
      controls.resume(expected)
    },
    position() {
      events.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_POSITION_EVENT, {
          detail: {
            count: 6,
            scrollTop: 0,
            viewportHeight: 100,
            stride: 100,
            range: { first: 1, last: 4 },
          },
        }),
      )
    },
  }
}

test('F50-AC85 F50-AC87: Given retained frames When original is selected Then all frames reset and positions request nothing until auto resumes', () => {
  const view = setup()
  view.original()
  for (const { post } of view.frames) {
    expect(post).toHaveBeenLastCalledWith({ type: 'slide:original' }, origin)
    post.mockClear()
  }
  view.position()
  vi.advanceTimersByTime(600)
  for (const { post } of view.frames) expect(post).not.toHaveBeenCalled()
  view.auto()
  for (const { post } of view.frames) {
    expect(post.mock.calls).toEqual([[{ type: 'slide:page-request' }, origin]])
  }
  expect(view.get).not.toHaveBeenCalled()
  view.dispose()
})

test('F50-AC87: Given auto resumes at page one When retained frames answer Then cached text applies immediately and only pages in range send after 600 ms', () => {
  const view = setup()
  view.original()
  view.auto()
  const [, , , edge, outside, cached] = view.frames
  edge.text(edge.request(), '四')
  outside.text(outside.request(), '五')
  const id = cached.request()
  cached.text(id, '既訳')
  expect(cached.post).toHaveBeenLastCalledWith(
    { type: 'slide:translation', id, texts: ['Cached'] },
    origin,
  )
  expect(view.onShown).not.toHaveBeenCalled()
  cached.confirm(id)
  expect(view.onShown).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(599)
  expect(view.get).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(view.get.mock.calls).toEqual([[['四']]])
  view.dispose()
})

test.each([{ reply: ['Old'] }, { reply: null }])(
  'F50-AC87 F50-AC88: Given a new request When the old answer $reply and old id arrive Then only the new confirmation releases the hold',
  async ({ reply }) => {
    const view = setup()
    const [first] = view.frames
    const old = first.request()
    first.text(old, '古い')
    vi.advanceTimersByTime(600)
    expect(view.get).toHaveBeenCalledOnce()
    view.original()
    view.auto()
    const id = first.request()
    expect(id).not.toBe(old)
    first.post.mockClear()
    view.answer.resolve(reply)
    await view.answer.promise
    first.text(old, '既訳')
    expect(first.post).not.toHaveBeenCalled()
    first.text(id, '既訳')
    first.confirm(old)
    expect(view.onShown).not.toHaveBeenCalled()
    expect(first.marks.has(HOLD_STARTED)).toBe(true)
    first.confirm(id)
    expect(view.onShown).toHaveBeenCalledOnce()
    expect(first.marks.has(HOLD_ATTRIBUTE)).toBe(false)
    view.dispose()
  },
)

test('F50-AC87: Given a frame still navigating When auto resumes Then it is held before load to prevent a flash of the original and verification frames stay excluded', () => {
  const view = setup()
  view.original()
  const [ready, loading, verifying, reported] = view.frames
  loading.frame.contentDocument = { URL: 'about:blank' }
  reported.frame.contentDocument = { URL: 'about:blank' }
  verifying.marks.add('data-verifying')
  verifying.post.mockClear()
  view.auto()
  expect(loading.marks.has(HOLD_ATTRIBUTE)).toBe(true)
  loading.frame.dispatchEvent(new Event('load'))
  expect(loading.marks.has(HOLD_STARTED)).toBe(false)
  expect(verifying.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(verifying.post).not.toHaveBeenCalled()
  vi.advanceTimersByTime(3999)
  expect(ready.marks.has(HOLD_ATTRIBUTE)).toBe(true)
  reported.request()
  expect(reported.marks.has(HOLD_STARTED)).toBe(true)
  loading.frame.contentDocument = null
  loading.frame.dispatchEvent(new Event('load'))
  expect(loading.marks.has(HOLD_STARTED)).toBe(true)
  ready.request()
  vi.advanceTimersByTime(1)
  expect(reported.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(reported.marks.has(HOLD_STARTED)).toBe(false)
  expect(loading.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(loading.marks.has(HOLD_STARTED)).toBe(false)
  expect(ready.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(ready.marks.has(HOLD_STARTED)).toBe(false)
  view.original()
  view.auto(false)
  expect(ready.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  view.dispose()
})

test('F50-AC87 F50-AC80: Given no load or page report after resuming When four seconds pass Then the hold ends and a late translation applies without hiding the frame again', () => {
  const view = setup()
  view.original()
  const [silent] = view.frames
  silent.frame.contentDocument = { URL: 'about:blank' }
  view.auto()
  vi.advanceTimersByTime(3999)
  expect(silent.marks.has(HOLD_ATTRIBUTE)).toBe(true)
  expect(silent.marks.has(HOLD_STARTED)).toBe(false)
  vi.advanceTimersByTime(1)
  expect(silent.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(silent.marks.has(HOLD_STARTED)).toBe(false)
  silent.frame.contentDocument = null
  silent.frame.dispatchEvent(new Event('load'))
  const id = silent.request()
  expect(silent.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  expect(silent.marks.has(HOLD_STARTED)).toBe(false)
  silent.text(id, '既訳')
  silent.confirm(id)
  expect(view.onShown).toHaveBeenCalledOnce()
  view.dispose()
})
