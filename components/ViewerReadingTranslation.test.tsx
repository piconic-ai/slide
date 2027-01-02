import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import {
  READING_TRANSLATION_REQUEST_EVENT,
  READING_TRANSLATION_STATE_EVENT,
} from '../src/share/viewer-translation-events'
import { ViewerReading } from './ViewerReading'

const { mount, seed } = vi.hoisted(() => ({
  mount: vi.fn<(callback: () => void) => void>(),
  seed: { choice: 'auto-unseen', readingShown: false, everShown: false },
}))

vi.mock('@barefootjs/client', async (original) => {
  const client = await original<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: mount,
    // Seed the JSX snapshot before mounting. Clicks use the live signals.
    createSignal: <T,>(initial: T) => {
      if (Array.isArray(initial)) return client.createSignal(['/#1'])
      if (initial && typeof initial === 'object' && 'readingShown' in initial)
        return client.createSignal({ ...seed })
      return client.createSignal(initial)
    },
  }
})

afterEach(() => {
  mount.mockClear()
  vi.unstubAllGlobals()
  Object.assign(seed, {
    choice: 'auto-unseen',
    readingShown: false,
    everShown: false,
  })
})

function elements(node: unknown): JSXNode[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement(node)) return []
  return [node, ...elements(node.children)]
}

const english = {
  label: 'Automatic translation',
  notice: 'Auto-translated from Japanese',
}

function renderReading(translation?: typeof english) {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { toggle: vi.fn() } },
      querySelector: () => null,
    }),
  )
  const viewer = new EventTarget()
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ViewerReading({
      translation,
      translationExpected: false,
      label: 'Read',
      fullscreenLabel: 'Full screen',
      menuLabel: 'Menu',
      originalLabel: 'Show original',
      menuBackLabel: 'Back to viewer',
      menuVerticalLabel: 'Vertical reading',
      pagingShowLabel: 'Show paging',
      pagingHideLabel: 'Hide paging',
      previousLabel: 'Previous',
      nextLabel: 'Next',
      pageTitle: 'Page {n}',
      backLabel: 'Back',
      title: 'Talk',
    }),
    dispose,
  }))
  const nodes = elements(tree)
  const find = (name: string) =>
    nodes.find((node) => node.props.className === name)
  const pages = find('reading-pages')!
  pages.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  return {
    viewer,
    dispose,
    header: find('reading-header')!,
    pages,
    slot: find('reading-translation-slot'),
    button: find('reading-translation-button'),
    notice: find('reading-translation-notice'),
  }
}

test.each([english, { label: '自動翻訳', notice: '英語から自動翻訳' }])(
  'F49-AC61 F49-AC65 F49-AC71: Given $label before translation When rendered Then its hidden button comes before fullscreen and the blank notice precedes page one',
  (copy) => {
    const v = renderReading(copy)
    const header = v.header.children.filter(isValidElement)
    expect(header.map((node) => node.props.className)).toEqual([
      'reading-back',
      'reading-title',
      'reading-translation-slot',
      'reading-switch',
    ])
    expect(v.slot!.children).toContain(v.button)
    expect(v.button!.props).toMatchObject({
      type: 'button',
      'aria-label': copy.label,
      hidden: true,
    })
    const icon = elements(v.button).find((node) => node.tag === 'svg')!
    expect(icon.props).toMatchObject({
      'aria-hidden': 'true',
      stroke: 'currentColor',
    })
    const start = elements(v.pages.children).slice(0, 2)
    expect(start.map((node) => node.props.className)).toEqual([
      'reading-translation-notice',
      'reading-page',
    ])
    expect(v.notice!.children.join('')).toBe('')
    v.dispose()
  },
)

test('F49-AC62 F49-AC63: Given a translated reading page When rendered Then the switch is pressed and the notice appears once', () => {
  Object.assign(seed, {
    choice: 'auto-seen',
    readingShown: true,
    everShown: true,
  })
  const v = renderReading(english)
  expect(v.button!.props).toMatchObject({
    hidden: false,
    'aria-pressed': 'true',
  })
  expect(v.notice!.children.join('')).toBe(english.notice)
  const notices = elements(v.pages).filter(
    (node) => node.props.className === 'reading-translation-notice',
  )
  expect(notices).toHaveLength(1)
  v.dispose()
})

test('F49-AC64: Given original after a translation When reading opens Then the unpressed button remains with a blank notice', () => {
  Object.assign(seed, { choice: 'original', everShown: true })
  const v = renderReading(english)
  expect(v.button!.props).toMatchObject({
    hidden: false,
    'aria-pressed': 'false',
  })
  expect(v.notice!.children.join('')).toBe('')
  v.dispose()
})

test('F49-AC65: Given disabled translation When rendered Then neither the slot nor the notice is present', () => {
  const v = renderReading()
  expect(v.slot).toBeUndefined()
  expect(v.button).toBeUndefined()
  expect(v.notice).toBeUndefined()
  v.dispose()
})

test('F50-AC84 F50-AC87 F50-AC89: Given a fresh reader When the owner reports translation then original Then clicks request the opposite choice only on the nearest viewer', () => {
  const v = renderReading(english)
  const requests: unknown[] = []
  v.viewer.addEventListener(READING_TRANSLATION_REQUEST_EVENT, (event) => {
    if (event instanceof CustomEvent)
      requests.push([event.detail, event.bubbles])
  })
  const state = (kind: string, readingShown: boolean) =>
    v.viewer.dispatchEvent(
      new CustomEvent(READING_TRANSLATION_STATE_EVENT, {
        detail: { kind, readingShown },
      }),
    )
  v.button!.props.onClick()
  state('auto-seen', true)
  v.button!.props.onClick()
  state('original', false)
  v.button!.props.onClick()
  expect(requests).toEqual([
    [{ kind: 'original' }, false],
    [{ kind: 'auto' }, false],
  ])
  v.dispose()
})
