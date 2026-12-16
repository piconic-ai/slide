import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { TRANSLATION_SHOWN_EVENT } from '../src/share/viewer-translation-events'
import type { NoticeText } from '../src/share/viewer-translation-notice'
import { ViewerTranslation } from './ViewerTranslation'

const { mount, get, signals } = vi.hoisted(() => ({
  mount: vi.fn<(callback: () => void) => void>(),
  get: vi.fn<() => Promise<string[] | null>>(),
  signals: { index: 0, values: [] as unknown[] },
}))

vi.mock('../src/share/viewer-translation-source-client', () => ({
  createTranslationSource: () => ({ answered: () => undefined, get }),
}))

vi.mock('@barefootjs/client', async (original) => {
  const client = await original<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: mount,
    // Read the JSX again with the mounted component's live signals.
    createSignal: <T,>(value: T) =>
      (signals.values[signals.index++] ??= client.createSignal(value)),
  }
})

afterEach(() => {
  signals.values.length = 0
  mount.mockClear()
  get.mockReset()
  vi.unstubAllGlobals()
})

function snapshot(target: NoticeText = 'title') {
  signals.index = 0
  const tree = ViewerTranslation({
    endpoint: '/translate',
    target: 'en',
    maxSentences: 10,
    maxSentenceChars: 100,
    maxTotalChars: 1000,
    notice: 'Auto-translated from Japanese',
    pending: 'Translating…',
    original: 'Show original',
    expected: target === 'title',
    candidates: [target],
  })
  if (!isValidElement(tree)) throw new Error('Missing translation row')
  const row = tree.children[0]
  if (!isValidElement(row)) throw new Error('Missing notice')
  const button = row.children.find(
    (child) => isValidElement(child) && child.props.type === 'button',
  )
  if (!isValidElement(button)) throw new Error('Missing original button')
  return { tree, row, button }
}

function mountViewer(target: NoticeText = 'title') {
  const origin = 'https://slides.example'
  const postMessage = vi.fn()
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin },
    contentWindow: { postMessage },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
    focus: vi.fn(),
  })
  class Piece {
    data = '星空'
  }
  const node = new Piece()
  const heading = {
    get textContent() {
      return node.data
    },
    set textContent(value: string) {
      node.data = value
    },
    style: { minHeight: '' },
    getBoundingClientRect: () => ({ top: 10, bottom: 50, height: 40 }),
    querySelectorAll: () => [{ firstChild: node, childNodes: [node] }],
    contains: (child: unknown) => child === node,
    hasAttribute: () => true,
    removeAttribute() {},
  }
  const selectorFor = {
    title: '.viewer-title h1',
    description: '.viewer-description',
    article: '.article-text',
    'article-frame': null,
  }
  const textSelector = selectorFor[target]
  const viewer = Object.assign(new EventTarget(), {
    isConnected: true,
    contains: (node: unknown) => node === heading,
    querySelectorAll: () => [],
    querySelector(selector: string) {
      if (selector === 'iframe#deck[data-share]') return frame
      if (textSelector && selector.startsWith(textSelector)) return heading
      return null
    },
  })
  vi.stubGlobal('Text', Piece)
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { innerHeight: 800 }),
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      title:
        (target === 'title' ? '星空' : 'Sky') + ' - @owner - slide.community',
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
  const shown = vi.fn()
  document.addEventListener(TRANSLATION_SHOWN_EVENT, (event) => {
    if (event instanceof CustomEvent) shown(event.detail)
  })
  const reply = Promise.withResolvers<string[] | null>()
  get.mockReturnValue(reply.promise)
  const { tree, button, dispose } = createRoot((dispose) => ({
    ...snapshot(target),
    dispose,
  }))
  tree.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  const report = (data: unknown) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data,
      }),
    )
  report({ type: 'slide:page', page: 1 })
  const id = postMessage.mock.lastCall![0].id
  report({ type: 'slide:text', id, page: 1, texts: [] })
  return { reply, heading, shown, dispose, click: () => button.props.onClick() }
}

test('F50-AC123 F50-AC124: Given a textless frame and a translated title, When the reader presses Show original in the notice, Then both titles revert and the row collapses', async () => {
  const viewer = mountViewer()
  try {
    expect(snapshot().tree.props.hidden).toBe(false)
    expect(snapshot().row.props['aria-hidden']).toBe('true')
    viewer.reply.resolve(['Starry sky'])
    await viewer.reply.promise
    expect(viewer.heading.textContent).toBe('Starry sky')
    expect(document.title).toBe('Starry sky - @owner - slide.community')
    expect(viewer.shown.mock.calls).toEqual([[false]])
    const { tree, row, button } = snapshot()
    expect(tree.props.hidden).toBe(false)
    expect(row.props['aria-hidden']).toBe('false')
    expect(row.props['data-idle']).toBeUndefined()
    const paragraph = row.children[0]
    if (!isValidElement(paragraph)) throw new Error('Missing notice text')
    expect(String(paragraph)).toContain('Auto-translated from Japanese')
    expect(button.props.hidden).toBe(false)
    expect(button.props.children).toBe('Show original')
    viewer.click()
    expect(viewer.heading.textContent).toBe('星空')
    expect(document.title).toBe('星空 - @owner - slide.community')
    expect(snapshot().tree.props.hidden).toBe(true)
  } finally {
    viewer.dispose()
  }
})

test.each(['description', 'article'] as const)(
  'F50-AC123 F50-AC124: Given only a translated %s, When the reader presses Show original, Then the text reverts and the notice collapses',
  async (target) => {
    const viewer = mountViewer(target)
    try {
      expect(snapshot(target).tree.props.hidden).toBe(false)
      viewer.reply.resolve(['Starry sky'])
      await viewer.reply.promise
      expect(viewer.heading.textContent).toBe('Starry sky')
      const { tree, row, button } = snapshot(target)
      expect(tree.props.hidden).toBe(false)
      expect(row.props['aria-hidden']).toBe('false')
      expect(button.props.hidden).toBe(false)
      viewer.click()
      expect(viewer.heading.textContent).toBe('星空')
      expect(snapshot(target).tree.props.hidden).toBe(true)
    } finally {
      viewer.dispose()
    }
  },
)

test('F50-AC123: Given a textless frame and a pending title, When the title is refused, Then the reserved row collapses', async () => {
  const viewer = mountViewer()
  try {
    expect(snapshot().tree.props.hidden).toBe(false)
    viewer.reply.resolve(null)
    await viewer.reply.promise
    expect(snapshot().tree.props.hidden).toBe(true)
  } finally {
    viewer.dispose()
  }
})
