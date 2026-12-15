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
      original: 'Show original',
      expected: true,
    }),
    dispose,
  }))
  if (!isValidElement(tree)) throw new Error('Missing translation row')
  tree.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  const row = tree.children[0]
  if (!isValidElement(row)) throw new Error('Missing notice')
  // Hono represents button tags as functions in the JSX tree.
  const button = row.children.find(
    (child) =>
      isValidElement(child) &&
      child.props.type === 'button' &&
      child.props.className === 'button-secondary' &&
      child.props.children === 'Show original',
  )
  if (!isValidElement(button)) throw new Error('Missing original button')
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
    expect(v.frame.focus).toHaveBeenCalledTimes(
      route === 'viewer button' ? 1 : 0,
    )
    v.dispose()
  },
)
