import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ViewerShareMenu } from './ViewerShareMenu'

// Hydration assigns refs before mount callbacks run; replay that order here.
const mounts = vi.hoisted(() => [] as Array<() => void>)
vi.mock('@barefootjs/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@barefootjs/client')>()),
  onMount: (fn: () => void) => {
    mounts.push(fn)
  },
}))

afterEach(() => {
  mounts.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function elements(node: unknown): JSXNode[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement(node)) return []
  return [node, ...elements(node.children)]
}

function mountMenu(options: {
  embedCode?: string | null
  share?: (data: ShareData) => Promise<void>
  currentSlide?: string
}) {
  const listeners = new Map<string, EventListener>()
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: EventListener) =>
      listeners.set(type, listener),
    removeEventListener: (type: string, listener: EventListener) => {
      if (listeners.get(type) === listener) listeners.delete(type)
    },
  })
  const writeText = vi.fn<(value: string) => Promise<void>>()
  vi.stubGlobal('navigator', {
    clipboard: { writeText },
    ...(options.share ? { share: options.share } : {}),
  })
  const pageListeners = new Map<string, () => void>()
  const viewer = {
    dataset: { currentSlide: options.currentSlide } as {
      currentSlide?: string
    },
    addEventListener: (type: string, listener: () => void) =>
      pageListeners.set(type, listener),
    removeEventListener: (type: string, listener: () => void) => {
      if (pageListeners.get(type) === listener) pageListeners.delete(type)
    },
  }
  const inputs = new Map(
    ['share-url', 'viewer-page-url'].map((id) => [
      id,
      {
        value: `https://slide.example/@alice/deck#${id}`,
        hidden: true,
        focus: vi.fn(),
        select: vi.fn(),
      },
    ]),
  )
  const root = {
    closest: (selector: string) => (selector === '.viewer' ? viewer : null),
    querySelector: (selector: string) => inputs.get(selector.slice(1)),
  }
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ViewerShareMenu({
      title: 'Deck',
      url: 'https://slide.example/@alice/deck',
      embedCode: options.embedCode ?? null,
      lang: 'en',
    }),
    dispose,
  }))
  const nodes = elements(tree)
  nodes.find((node) => node.tag === 'details')!.props.ref(root)
  for (const mount of mounts) mount()
  const press = (attribute: string, value = '') =>
    nodes.find((node) => node.props[attribute] === value)!.props.onClick()
  return {
    dispose,
    inputs,
    listeners,
    nodes,
    pageListeners,
    press,
    viewer,
    writeText,
  }
}

test('Given the viewer shows page 3, When the reader shares through another app, Then the page URL is offered and a dismissed sheet is ignored', async () => {
  const share = vi.fn(() => Promise.reject(new Error('AbortError')))
  const { dispose, press } = mountMenu({
    share,
    currentSlide: '/@alice/deck/3',
  })
  try {
    press('data-viewer-native-share')
    await Promise.resolve()
    expect(share).toHaveBeenCalledWith({
      title: 'Deck',
      url: 'https://slide.example/@alice/deck/3',
    })
  } finally {
    dispose()
  }
})

test('Given the viewer moves to page 5, When the reader shares, Then page 5 is offered, and leaving stops following the viewer', () => {
  const share = vi.fn(() => Promise.resolve())
  const { dispose, pageListeners, press, viewer } = mountMenu({ share })
  try {
    viewer.dataset.currentSlide = '/@alice/deck/5'
    pageListeners.get('viewer-page-changed')!()
    press('data-viewer-native-share')
    expect(share).toHaveBeenCalledWith({
      title: 'Deck',
      url: 'https://slide.example/@alice/deck/5',
    })
  } finally {
    dispose()
  }
  expect(pageListeners.has('viewer-page-changed')).toBe(false)
})

test('Given no reported page, When the reader shares, Then the deck URL is offered', () => {
  const share = vi.fn(() => Promise.resolve())
  const { dispose, press } = mountMenu({ share })
  try {
    press('data-viewer-native-share')
    expect(share).toHaveBeenCalledWith({
      title: 'Deck',
      url: 'https://slide.example/@alice/deck',
    })
  } finally {
    dispose()
  }
})

test('Given the share URL and page URL, When each copy button is pressed, Then each value is copied and leaving resets the feedback', async () => {
  vi.useFakeTimers()
  const { dispose, listeners, press, writeText } = mountMenu({})
  try {
    writeText.mockResolvedValue(undefined)
    await press('data-viewer-copy', 'share-url')
    await press('data-viewer-copy', 'viewer-page-url')
    expect(writeText.mock.calls).toEqual([
      ['https://slide.example/@alice/deck#share-url'],
      ['https://slide.example/@alice/deck#viewer-page-url'],
    ])
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    listeners.get('pagehide')!(new Event('pagehide'))
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    dispose()
  }
  expect(listeners.has('pagehide')).toBe(false)
})

test('Given an embed code whose field is not on the page, When its copy button is pressed, Then nothing is written', () => {
  const { dispose, nodes, press, writeText } = mountMenu({
    embedCode: '<iframe></iframe>',
  })
  try {
    expect(nodes.some((node) => node.props.id === 'embed-code')).toBe(true)
    press('data-viewer-copy', 'embed-code')
    expect(writeText).not.toHaveBeenCalled()
  } finally {
    dispose()
  }
})
