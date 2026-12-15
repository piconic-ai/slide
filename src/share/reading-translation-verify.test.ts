import { afterEach, expect, test, vi } from 'vitest'
import { MAX_PAGE } from './path'
import type { startFlipCount } from './reading-flip-client'
import {
  FLIP_START_DELAY_MS,
  observeReadingPages,
} from './reading-pages-client'
import { watchReadingTranslation } from './reading-translation-client'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const origin = 'https://deck.example'
const texts = ['こんにちは']
const answer = ['Hello']

function report(source: object, data: unknown) {
  window.dispatchEvent(
    Object.assign(new Event('message'), { source, origin, data }),
  )
}

function setup({ verifying = false, probing = false, slide = 1 } = {}) {
  vi.useFakeTimers()
  vi.stubGlobal('window', new EventTarget())
  let sequence = 0
  vi.stubGlobal('crypto', { randomUUID: () => 'id-' + ++sequence })
  let sync!: () => void
  const observe = vi.fn()
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        sync = callback
      }
      observe = observe
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )

  const marks = new Set([HOLD_ATTRIBUTE])
  if (verifying) marks.add('data-verifying')
  const child = { postMessage: vi.fn() }
  const box = {
    firstElementChild: child,
    querySelector: (): EventTarget => frame,
  }
  const frame = Object.assign(new EventTarget(), {
    src: origin + '/?slide=' + slide + '#1',
    parentElement: box,
    contentWindow: child,
    contentDocument: null,
    hasAttribute: (name: string) => marks.has(name),
    setAttribute: (name: string) => marks.add(name),
    removeAttribute: (name: string) => marks.delete(name),
  })
  const viewer = Object.assign(new EventTarget(), {
    dataset: {},
    querySelector: () => ({ src: origin + '/', dataset: {} }),
  })
  const attributes = new Set<string>()
  const column = {
    closest: () => viewer,
    parentElement: {},
    contains: (node: unknown) => node === frame,
    querySelectorAll: (selector: string) =>
      selector === 'iframe.reading-frame' ? [frame] : [box],
    toggleAttribute: (name: string, on: boolean) =>
      on ? attributes.add(name) : attributes.delete(name),
    removeAttribute: (name: string) => attributes.delete(name),
    hasAttribute: (name: string) => attributes.has(name),
  } as unknown as HTMLElement
  const probe = { contentWindow: {} as Window, remove: vi.fn() }
  const flip = vi.fn<typeof startFlipCount>(() => () => {})
  const stopPages = probing
    ? observeReadingPages(
        column,
        vi.fn(),
        () => probe,
        flip,
        undefined,
        () => {
          marks.add('data-verifying')
          sync()
          return () => {
            marks.delete('data-verifying')
          }
        },
      )
    : undefined
  const reply = Promise.withResolvers<string[]>()
  const source = {
    answered: vi.fn(
      (_texts: readonly string[]): string[] | undefined => undefined,
    ),
    get: vi.fn((_texts: readonly string[]) => reply.promise),
  }
  const controls = watchReadingTranslation(column, {
    source,
    target: 'en',
    caps: { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 },
    now: () => Date.now(),
    schedule: (callback, delay) => Number(setTimeout(callback, delay)),
    cancel: (timer) => clearTimeout(timer),
  })
  controls.update({
    count: 1,
    scrollTop: 0,
    viewportHeight: 100,
    stride: 100,
    range: { first: 1, last: 1 },
  })
  function messages(type: string) {
    return child.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === type)
  }
  return {
    source,
    frame,
    marks,
    column,
    observe,
    messages,
    page: (page = slide) => report(child, { type: 'slide:page', page }),
    text() {
      const { id } = messages('slide:text-request').at(-1)
      report(child, { type: 'slide:text', page: 1, texts, id })
      return id
    },
    verify(on: boolean) {
      if (on) marks.add('data-verifying')
      else marks.delete('data-verifying')
      sync()
    },
    probe(page: number) {
      report(probe.contentWindow, { type: 'slide:page', page })
      sync()
    },
    fail() {
      vi.advanceTimersByTime(FLIP_START_DELAY_MS)
      flip.mock.calls[0][2]({ kind: 'failed' })
      sync()
    },
    async finish() {
      reply.resolve(answer)
      await vi.advanceTimersByTimeAsync(0)
    },
    dispose() {
      controls.dispose()
      stopPages?.()
    },
  }
}

test('F50-AC91: Given a verifying frame, When load and page reports arrive, Then only verification ending starts the hold and requests the current text', async () => {
  const v = setup({ verifying: true })
  expect(v.observe).toHaveBeenCalledWith(
    v.column,
    expect.objectContaining({
      attributeFilter: expect.arrayContaining([
        'data-verifying',
        'data-probing',
      ]),
    }),
  )
  v.frame.dispatchEvent(new Event('load'))
  v.page()
  vi.advanceTimersByTime(4000)
  expect(v.marks.has(HOLD_ATTRIBUTE)).toBe(true)
  expect(v.messages('slide:page-request')).toEqual([])
  expect(v.messages('slide:text-request')).toEqual([])
  v.verify(false)
  expect(v.messages('slide:page-request')).toHaveLength(1)
  v.page()
  const id = v.text()
  await v.finish()
  expect(v.messages('slide:translation')).toEqual([
    { type: 'slide:translation', id, texts: answer },
  ])
  v.dispose()
})

test.each(['during', 'after'])(
  'F50-AC75 F50-AC91: Given a pending translation, When it arrives %s verification, Then the old answer is ignored and the original deadline stands',
  async (when) => {
    const v = setup()
    v.page()
    const old = v.text()
    vi.advanceTimersByTime(600)
    expect(v.source.get).toHaveBeenCalledTimes(1)
    v.verify(true)
    v.page()
    expect(v.messages('slide:text-request')).toHaveLength(1)
    if (when === 'during') await v.finish()
    v.verify(false)
    v.page()
    expect(v.messages('slide:text-request').at(-1).id).not.toBe(old)
    if (when === 'after') await v.finish()
    expect(v.messages('slide:translation')).toEqual([])
    vi.advanceTimersByTime(3400)
    expect(v.marks.has(HOLD_ATTRIBUTE)).toBe(false)
    v.dispose()
  },
)

test('F50-AC91: Given an unknown count, When flipping fails without a count, Then the first page is queried again and translated without another scroll', async () => {
  const v = setup({ probing: true })
  v.page()
  const old = v.text()
  v.probe(MAX_PAGE)
  vi.advanceTimersByTime(600)
  expect(v.column.hasAttribute('data-probing')).toBe(true)
  expect(v.source.get).not.toHaveBeenCalled()
  v.fail()
  expect(v.column.hasAttribute('data-probing')).toBe(false)
  expect(v.messages('slide:page-request')).toHaveLength(2)
  expect(v.source.get).not.toHaveBeenCalled()
  v.page()
  expect(v.text()).not.toBe(old)
  expect(v.source.get).toHaveBeenCalledWith(texts)
  await v.finish()
  expect(v.messages('slide:translation')).toHaveLength(1)
  v.dispose()
})

test('F50-AC91: Given queued text during probing, When the page count becomes known, Then the stable first page is sent without another report', async () => {
  const v = setup({ probing: true })
  v.page()
  v.text()
  vi.advanceTimersByTime(600)
  expect(v.source.get).not.toHaveBeenCalled()
  v.probe(1)
  expect(v.source.get).toHaveBeenCalledTimes(1)
  await v.finish()
  expect(v.messages('slide:translation')).toHaveLength(1)
  v.dispose()
})

test('F50-AC76 F50-AC91: Given a cached answer, When the probe finds the last page, Then only the confirmed column receives the translation', () => {
  const v = setup({ probing: true })
  v.source.answered.mockReturnValue(answer)
  v.page()
  v.text()
  expect(v.messages('slide:translation')).toEqual([])
  v.probe(1)
  expect(v.column.hasAttribute('data-probing')).toBe(false)
  expect(v.messages('slide:translation')).toHaveLength(1)
  expect(v.source.get).not.toHaveBeenCalled()
  v.dispose()
})

test('F50-AC74 F50-AC91: Given a peitho frame reporting slide two in box one, When its page changes to one, Then only the matching current page is requested', async () => {
  const v = setup({ slide: 2 })
  v.page()
  vi.advanceTimersByTime(600)
  expect(v.messages('slide:text-request')).toEqual([])
  expect(v.source.get).not.toHaveBeenCalled()
  v.page(1)
  const id = v.text()
  expect(v.messages('slide:text-request')).toEqual([
    { type: 'slide:text-request', id },
  ])
  await v.finish()
  expect(v.messages('slide:translation')).toHaveLength(1)
  v.dispose()
})
