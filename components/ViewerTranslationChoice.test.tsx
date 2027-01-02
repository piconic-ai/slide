import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  READING_TRANSLATION_POSITION_EVENT,
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from '../src/share/viewer-translation-events'
import { HOLD_ATTRIBUTE } from '../src/share/viewer-translation-hold'
import { ViewerTranslation } from './ViewerTranslation'

// Assign the component ref before running its mount callback, as hydration does.
const mount = vi.hoisted(() => vi.fn<(callback: () => void) => void>())
vi.mock('../src/share/translation-told-client', () => ({
  isNewsAt: () => false,
  keepTold() {},
}))

vi.mock('@barefootjs/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@barefootjs/client')>()),
  onMount: mount,
}))

afterEach(() => {
  mount.mockClear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function renderViewer() {
  const origin = 'https://slides.example'
  const postMessage = vi.fn()
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin },
    contentWindow: { postMessage },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
    focus: vi.fn(),
  })
  let column: EventTarget | null = null
  const viewer = Object.assign(new EventTarget(), {
    querySelectorAll: () => [],
    querySelector: (selector: string) => {
      if (selector === 'iframe#deck[data-share]') return frame
      if (selector === '.reading-pages') return column
      if (selector === '.reading-screen:not([hidden])') return column
      return null
    },
  })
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
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const states: unknown[] = []
  viewer.addEventListener(READING_TRANSLATION_STATE_EVENT, (event) => {
    if (event instanceof CustomEvent) states.push(event.detail)
  })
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
      expected: true,
    }),
    dispose,
  }))
  if (!isValidElement(tree)) throw new Error('Missing translation mark')
  tree.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  const button = tree.children[0]
  if (!isValidElement(button)) throw new Error('Missing translation switch')
  expect(button.props['aria-label']).toBe('Automatic translation')
  const report = (data: unknown) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
      }),
    )
  return {
    states,
    viewer,
    dispose,
    frame,
    postMessage,
    click: () => button.props.onClick(),
    sync: () => viewer.dispatchEvent(new Event(READING_TRANSLATION_SYNC_EVENT)),
    openReading(pages: EventTarget) {
      column = pages
      document.dispatchEvent(
        new CustomEvent(READING_TRANSLATION_POSITION_EVENT, {
          detail: {
            count: 1,
            scrollTop: 0,
            viewportHeight: 100,
            stride: 100,
            range: { first: 1, last: 1 },
          },
        }),
      )
    },
    show() {
      report({ type: 'slide:page', page: 1 })
      const id = postMessage.mock.lastCall![0].id
      report({ type: 'slide:translated', id })
    },
  }
}

test('F50-AC86: Given an open column with a held frame, When the viewer receives the original event, Then the reading frame is restored immediately without another position', () => {
  vi.useFakeTimers()
  const postMessage = vi.fn()
  const marks = new Set([HOLD_ATTRIBUTE])
  const box = {
    firstElementChild: true,
    querySelector: (): EventTarget => frame,
  }
  const frame = Object.assign(new EventTarget(), {
    src: 'https://deck.example/#1',
    parentElement: box,
    contentWindow: { postMessage },
    contentDocument: null,
    hasAttribute: (name: string) => marks.has(name),
    setAttribute: (name: string) => marks.add(name),
    removeAttribute: (name: string) => marks.delete(name),
  })
  const column = Object.assign(new EventTarget(), {
    hasAttribute: () => false,
    contains: (node: unknown) => node === frame,
    querySelectorAll: () => [box],
  })
  const v = renderViewer()
  v.show()
  v.openReading(column)
  expect(postMessage).toHaveBeenCalledWith(
    { type: 'slide:page-request' },
    'https://deck.example',
  )
  expect(marks.has(HOLD_ATTRIBUTE)).toBe(true)
  document.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
  expect(postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:original' },
    'https://deck.example',
  )
  expect(marks.has(HOLD_ATTRIBUTE)).toBe(false)
  v.dispose()
})

test('F50-AC86: Given a mounted viewer, When sync is requested, Then only its own requests receive the current choice until cleanup', () => {
  const v = renderViewer()
  expect(v.states).toEqual([{ kind: 'auto-unseen', readingShown: false }])
  document.dispatchEvent(new Event(READING_TRANSLATION_SYNC_EVENT))
  expect(v.states).toHaveLength(1)
  v.show()
  v.sync()
  expect(v.states).toEqual([
    { kind: 'auto-unseen', readingShown: false },
    { kind: 'auto-seen', readingShown: false },
    { kind: 'auto-seen', readingShown: false },
  ])
  v.dispose()
  v.sync()
  expect(v.states).toHaveLength(3)
})

test('F50-AC162: Given a translated viewer, When a child original event bubbles through the viewer and document, Then the translation stays until the viewer requests original', () => {
  const v = renderViewer()
  v.show()
  // Node's EventTarget has no DOM tree. Deliver the same child target at both levels.
  const event = new Event(TRANSLATION_ORIGINAL_EVENT, { bubbles: true })
  Object.defineProperty(event, 'target', { value: v.frame })
  v.viewer.dispatchEvent(event)
  document.dispatchEvent(event)
  expect(v.states).toHaveLength(2)
  expect(v.states.at(-1)).toMatchObject({ kind: 'auto-seen' })
  v.viewer.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
  expect(v.states.at(-1)).toMatchObject({ kind: 'original' })
  v.dispose()
})

test.each(['viewer button', 'phone fullscreen menu'])(
  'F50-AC86: Given a translated page, When choosing original via the %s, Then the viewer announces original and restores the frame',
  (route) => {
    const v = renderViewer()
    v.show()
    if (route === 'viewer button') v.click()
    else document.dispatchEvent(new Event(TRANSLATION_ORIGINAL_EVENT))
    expect(v.states).toEqual([
      { kind: 'auto-unseen', readingShown: false },
      { kind: 'auto-seen', readingShown: false },
      { kind: 'original', readingShown: false },
    ])
    expect(v.postMessage).toHaveBeenCalledWith(
      { type: 'slide:original' },
      'https://slides.example',
    )
    // The mark stays there, and with it the focus of who pressed it (F50-AC278).
    expect(v.frame.focus).not.toHaveBeenCalled()
    v.dispose()
  },
)

test('F50-AC278: Given a translated page in the regular viewer, When the mark is pressed twice, Then the viewer restores the original and asks for the page again in automatic mode', () => {
  const v = renderViewer()
  try {
    v.show()
    v.click()
    expect(v.states.at(-1)).toEqual({ kind: 'original', readingShown: false })
    expect(v.postMessage).toHaveBeenCalledWith(
      { type: 'slide:original' },
      'https://slides.example',
    )
    v.postMessage.mockClear()
    v.click()
    expect(v.states.at(-1)).toEqual({ kind: 'auto-seen', readingShown: false })
    expect(v.postMessage).toHaveBeenCalledWith(
      { type: 'slide:page-request' },
      'https://slides.example',
    )
  } finally {
    v.dispose()
  }
})
