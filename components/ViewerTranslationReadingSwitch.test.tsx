import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  READING_TRANSLATION_CLOSED_EVENT,
  READING_TRANSLATION_REQUEST_EVENT,
  READING_TRANSLATION_STATE_EVENT,
  TRANSLATION_SHOWN_EVENT,
} from '../src/share/viewer-translation-events'
import { HOLD_ATTRIBUTE } from '../src/share/viewer-translation-hold'
import { ViewerTranslation } from './ViewerTranslation'

const { mount, signals } = vi.hoisted(() => ({
  mount: vi.fn<(callback: () => void) => void>(),
  signals: [] as Array<() => unknown>,
}))
vi.mock('../src/share/translation-told-client', () => ({
  isNewsAt: () => false,
  keepTold() {},
}))

vi.mock('@barefootjs/client', async (importOriginal) => {
  const client = await importOriginal<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: mount,
    createSignal: <T,>(value: T) => {
      const pair = client.createSignal(value)
      signals.push(pair[0])
      return pair
    },
  }
})
vi.mock('../src/share/viewer-translation-source-client', () => ({
  createTranslationSource: () => ({ answered: () => ['Hello'] }),
}))

afterEach(() => {
  signals.length = 0
  mount.mockClear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const origin = 'https://slides.example'

function makeFrame() {
  const marks = new Set<string>()
  const post = vi.fn()
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin },
    src: origin + '/#1',
    contentWindow: { postMessage: post },
    contentDocument: null,
    hasAttribute: (key: string) => marks.has(key),
    setAttribute: (key: string) => marks.add(key),
    removeAttribute: (key: string) => marks.delete(key),
    toggleAttribute: (key: string, held: boolean) =>
      held ? marks.add(key) : marks.delete(key),
  })
  function report(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        source: frame.contentWindow,
        origin,
        data,
      }),
    )
  }
  return {
    frame,
    marks,
    post,
    translate(total = 1) {
      report({ type: 'slide:page', page: 1, total })
      const id = post.mock.lastCall![0].id
      report({ type: 'slide:text', id, page: 1, texts: ['こんにちは'] })
      expect(post).toHaveBeenLastCalledWith(
        { type: 'slide:translation', id, texts: ['Hello'] },
        origin,
      )
      return () => report({ type: 'slide:translated', id })
    },
  }
}

function renderViewer(expected = true) {
  vi.useFakeTimers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { contains: () => false } },
    }),
  )
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: '0px' }))
  const screen = new EventTarget()
  let open = true
  let changed = () => {}
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(private callback: () => void) {}
      observe(target: unknown) {
        if (target === screen) changed = this.callback
      }
      disconnect() {}
    },
  )
  const main = makeFrame()
  if (expected) main.marks.add(HOLD_ATTRIBUTE)
  const reading = makeFrame()
  const box = {
    firstElementChild: reading.frame,
    querySelector: () => reading.frame,
    getBoundingClientRect: () => ({ top: 0, height: 100 }),
  }
  Object.assign(reading.frame, { parentElement: box })
  const column = {
    hasAttribute: () => false,
    scrollTop: 0,
    clientHeight: 100,
    getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: () => [box],
    contains: (node: unknown) => node === reading.frame,
  }
  const viewer = Object.assign(new EventTarget(), {
    querySelectorAll: () => [],
    querySelector(selector: string) {
      if (selector === 'iframe#deck[data-share]') return main.frame
      if (selector === '.reading-pages') return column
      if (selector === '.reading-screen') return screen
      if (selector === '.reading-screen:not([hidden])' && open) return screen
      return null
    },
  })
  const states: unknown[] = []
  viewer.addEventListener(READING_TRANSLATION_STATE_EVENT, (event) => {
    if (event instanceof CustomEvent) states.push(event.detail)
  })
  const shown = vi.fn()
  document.addEventListener(TRANSLATION_SHOWN_EVENT, shown)
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ViewerTranslation({
      endpoint: '/translate',
      target: 'en',
      maxSentences: 10,
      maxSentenceChars: 100,
      maxTotalChars: 1000,
      notice: 'Translated',
      pending: 'Translating',
      label: 'Automatic translation',
      expected,
    }),
    dispose,
  }))
  if (!isValidElement(tree)) throw new Error('Missing translation mark')
  tree.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  return {
    states,
    /** What stands in the row of pages. */
    mark: () => signals[0]!(),
    main,
    reading,
    shown,
    dispose,
    request(detail: unknown, target: EventTarget = viewer) {
      target.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_REQUEST_EVENT, { detail }),
      )
    },
    open() {
      open = true
      changed()
    },
    close() {
      open = false
      document.dispatchEvent(new Event(READING_TRANSLATION_CLOSED_EVENT))
      changed()
    },
  }
}

test('F50-AC84 F50-AC87: Given an open column When switching to original and back Then only confirmed reading translations set readingShown', () => {
  const v = renderViewer()
  const confirm = v.reading.translate()
  expect(v.states).toEqual([{ kind: 'auto-unseen', readingShown: false }])
  confirm()
  expect(v.shown).not.toHaveBeenCalled()
  v.request({ kind: 'original' })
  for (const { post } of [v.main, v.reading]) {
    expect(post).toHaveBeenCalledWith({ type: 'slide:original' }, origin)
  }
  v.main.post.mockClear()
  v.request({ kind: 'auto' })
  confirm()
  expect(v.main.post).not.toHaveBeenCalled()
  v.reading.translate()()
  v.close()
  expect(v.states).toEqual([
    { kind: 'auto-unseen', readingShown: false },
    { kind: 'auto-seen', readingShown: true },
    { kind: 'original', readingShown: false },
    { kind: 'auto-seen', readingShown: false },
    { kind: 'auto-seen', readingShown: true },
    { kind: 'auto-seen', readingShown: false },
  ])
  v.dispose()
})

test('F50-AC282: Given slides of which no translation was expected, When they are read translated in the column and then in their own words, Then the viewer has the switch to come back with', () => {
  const v = renderViewer(false)
  expect(v.mark()).toBe('absent')
  v.reading.translate()()
  v.request({ kind: 'original' })
  v.close()
  expect(v.mark()).toBe('off')
  v.dispose()
})

test('F50-AC84 F50-AC282: Given another viewer or invalid detail When a request arrives Then only a local valid request changes the choice and closing in original keeps the main frame stopped', () => {
  const v = renderViewer()
  v.request({ kind: 'original' }, new EventTarget())
  v.request({ kind: 'original' }, document)
  v.request(null)
  v.request({ kind: 'shown' })
  v.request(Object.assign([], { kind: 'original' }))
  expect(v.states).toHaveLength(1)
  v.request({ kind: 'original' })
  v.main.post.mockClear()
  v.close()
  v.request({ kind: 'auto' })
  expect(v.main.post).not.toHaveBeenCalled()
  expect(v.states.at(-1)).toEqual({ kind: 'original', readingShown: false })
  v.dispose()
})

test('F50-AC88: Given auto was reselected When reading closes Then the main frame resumes with a hold and prefetches after confirmation without holding the same page again', () => {
  const v = renderViewer()
  v.request({ kind: 'original' })
  v.request({ kind: 'auto' })
  v.close()
  expect(v.main.post).toHaveBeenLastCalledWith(
    { type: 'slide:page-request' },
    origin,
  )
  expect(v.main.marks.has(HOLD_ATTRIBUTE)).toBe(true)
  v.main.translate(2)()
  expect(v.main.post).toHaveBeenCalledWith(
    { type: 'slide:text-request', id: expect.any(String), page: 2 },
    origin,
  )
  v.open()
  v.close()
  expect(v.main.marks.has(HOLD_ATTRIBUTE)).toBe(false)
  v.dispose()
})

test('F50-AC89: Given original was selected When the viewer mounts again Then it starts in unseen automatic mode', () => {
  const first = renderViewer()
  first.request({ kind: 'original' })
  first.dispose()
  const next = renderViewer()
  expect(next.states).toEqual([{ kind: 'auto-unseen', readingShown: false }])
  expect(next.reading.post).toHaveBeenCalledWith(
    { type: 'slide:page-request' },
    origin,
  )
  next.dispose()
})
