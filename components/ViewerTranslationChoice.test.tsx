import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
  TRANSLATION_ORIGINAL_EVENT,
} from '../src/share/viewer-translation-events'
import { ViewerTranslation } from './ViewerTranslation'

// Assign the component ref before running its mount callback, as hydration does.
const mount = vi.hoisted(() => vi.fn<(callback: () => void) => void>())
vi.mock('@barefootjs/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@barefootjs/client')>()),
  onMount: mount,
}))

afterEach(() => {
  mount.mockClear()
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
  const viewer = Object.assign(new EventTarget(), {
    querySelector: (selector: string) =>
      selector === 'iframe#deck[data-share]' ? frame : null,
  })
  vi.stubGlobal('window', new EventTarget())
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
    show() {
      report({ type: 'slide:page', page: 1 })
      const id = postMessage.mock.lastCall![0].id
      report({ type: 'slide:translated', id })
    },
  }
}

test('F50-AC86: Given a mounted viewer, When sync is requested, Then only its own requests receive the current choice until cleanup', () => {
  const v = renderViewer()
  expect(v.states).toEqual([{ kind: 'auto-unseen' }])
  document.dispatchEvent(new Event(READING_TRANSLATION_SYNC_EVENT))
  expect(v.states).toHaveLength(1)
  v.show()
  v.sync()
  expect(v.states).toEqual([
    { kind: 'auto-unseen' },
    { kind: 'auto-seen' },
    { kind: 'auto-seen' },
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
      { kind: 'auto-unseen' },
      { kind: 'auto-seen' },
      { kind: 'original' },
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
