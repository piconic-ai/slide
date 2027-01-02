import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  READING_TRANSLATION_STATE_EVENT,
  READING_TRANSLATION_SYNC_EVENT,
} from '../src/share/viewer-translation-events'
import { HOLD_ATTRIBUTE } from '../src/share/viewer-translation-hold'
import { ViewerReading } from './ViewerReading'

const { mount, observe, src } = vi.hoisted(() => ({
  mount: vi.fn<(callback: () => void) => void>(),
  observe: vi.fn(),
  src: 'https://deck.example/#1',
}))
vi.mock('@barefootjs/client', async (original) => {
  const client = await original<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: mount,
    // Seed the first frame so the test can invoke its ref as the column opens.
    createSignal: <T,>(value: T) =>
      client.createSignal(Array.isArray(value) ? [src] : value),
  }
})
vi.mock('../src/share/reading-scroll-client', () => ({
  observeReadingColumn: observe,
}))

afterEach(() => {
  mount.mockClear()
  observe.mockReset()
  vi.unstubAllGlobals()
})

function elements(node: unknown): JSXNode[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement(node)) return []
  return [node, ...elements(node.children)]
}

function renderReading() {
  const viewer = new EventTarget()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      history: { pushState: vi.fn() },
    }),
  )
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { toggle: vi.fn() } },
      querySelector: () => null,
    }),
  )
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ViewerReading({
      translationExpected: true,
      label: 'Read',
      title: 'Talk',
      pageTitle: 'Page {n}',
      fullscreenLabel: 'Full screen',
      backLabel: 'Back',
      originalLabel: 'Show original',
      menuLabel: 'Menu',
      menuBackLabel: 'Back to viewer',
      menuVerticalLabel: 'Vertical reading',
      pagingShowLabel: 'Show paging',
      pagingHideLabel: 'Hide paging',
      previousLabel: 'Previous',
      nextLabel: 'Next',
    }),
    dispose,
  }))
  const nodes = elements(tree)
  const trigger = nodes.find((node) => node.props['aria-label'] === 'Read')!
  const back = nodes.find((node) => node.props['aria-label'] === 'Back')!
  const pages = nodes.find((node) => node.props['data-reading-pages'] === '')!
  const iframe = nodes.find((node) => node.tag === 'iframe')!
  trigger.props.ref({ focus: vi.fn() })
  back.props.ref({ focus: vi.fn() })
  pages.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()

  function load() {
    const marks = new Set<string>()
    const frame = Object.assign(new EventTarget(), {
      tagName: 'IFRAME',
      getAttribute: () => null,
      setAttribute: (name: string) => marks.add(name),
      removeAttribute: (name: string) => marks.delete(name),
    })
    iframe.props.ref(frame)
    return [...marks]
  }
  return { viewer, dispose, load, open: () => trigger.props.onClick() }
}

test('F50-AC86: Given original is selected, When vertical reading opens or reopens, Then sync precedes column observation and the first frame loads without a hold', () => {
  const v = renderReading()
  const steps: string[] = []
  v.viewer.addEventListener(READING_TRANSLATION_SYNC_EVENT, () => {
    steps.push('sync')
    v.viewer.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_STATE_EVENT, {
        detail: { kind: 'original' },
      }),
    )
  })
  observe.mockImplementation(() => {
    steps.push(...v.load())
    return () => {}
  })
  v.open()
  window.dispatchEvent(new Event('popstate'))
  v.open()
  expect(steps).toEqual(['sync', 'src', 'sync', 'src'])
  v.dispose()
})

test('F50-AC86: Given translation is expected, When another viewer reports original, Then only a valid local state can remove the hold from new frames', () => {
  const v = renderReading()
  const state = (kind: string) =>
    new CustomEvent(READING_TRANSLATION_STATE_EVENT, { detail: { kind } })
  const foreign = state('original')
  Object.defineProperty(foreign, 'target', { value: new EventTarget() })
  v.viewer.dispatchEvent(foreign)
  expect(v.load()).toEqual([HOLD_ATTRIBUTE, 'src'])
  v.viewer.dispatchEvent(state('original'))
  v.viewer.dispatchEvent(state('unknown'))
  expect(v.load()).toEqual(['src'])
  v.dispose()
})
