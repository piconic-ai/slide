import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { TRANSLATION_SHOWN_EVENT } from '../src/share/viewer-translation-events'
import type { NoticeText } from '../src/share/viewer-translation-notice'
import { ViewerTranslation } from './ViewerTranslation'

const { mount, get, signals, told } = vi.hoisted(() => ({
  told: { isNewsAt: vi.fn(() => false), keepTold: vi.fn() },
  mount: vi.fn<(callback: () => void) => void>(),
  get: vi.fn<() => Promise<string[] | null>>(),
  signals: { index: 0, values: [] as unknown[] },
}))

vi.mock('../src/share/viewer-translation-source-client', () => ({
  createTranslationSource: () => ({ answered: () => undefined, get }),
}))

vi.mock('../src/share/translation-told-client', () => told)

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
    label: 'Automatic translation',
    expected: target === 'title',
    candidates: [target],
  })
  if (!isValidElement(tree)) throw new Error('Missing translation mark')
  const [button, status] = tree.children
  if (!isValidElement(button)) throw new Error('Missing translation switch')
  if (!isValidElement(status)) throw new Error('Missing words')
  return {
    tree,
    words: status,
    status: String(status).replace(/<!--[\s\S]*?-->/g, ''),
    button,
  }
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
    dataset: {},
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
  return {
    report,
    postMessage,
    reply,
    heading,
    shown,
    dispose,
    click: () => button.props.onClick(),
  }
}

test('F50-AC123 F50-AC278: Given a textless frame and a translated title, When the reader presses the mark, Then both titles revert and the mark turns off', async () => {
  const viewer = mountViewer()
  try {
    expect(snapshot().button.props.hidden).toBe(false)
    expect(snapshot().tree.props['data-idle']).toBe('')
    viewer.reply.resolve(['Starry sky'])
    await viewer.reply.promise
    expect(viewer.heading.textContent).toBe('Starry sky')
    expect(document.title).toBe('Starry sky - @owner - slide.community')
    expect(viewer.shown.mock.calls).toEqual([[false]])
    const { tree, status, button } = snapshot()
    expect(button.props.hidden).toBe(false)
    expect(tree.props['data-idle']).toBeUndefined()
    expect(status).toContain('Auto-translated from Japanese')
    expect(button.props.disabled).toBe(false)
    expect(button.props.pressed).toBe(true)
    expect(button.props['aria-label']).toBe('Automatic translation')
    viewer.click()
    expect(viewer.heading.textContent).toBe('星空')
    expect(document.title).toBe('星空 - @owner - slide.community')
    const next = snapshot()
    expect(next.button.props.hidden).toBe(false)
    expect(next.tree.props['data-idle']).toBeUndefined()
    expect(String(next.button)).toContain('aria-pressed="false"')
    expect(next.status).toContain('></span>')
  } finally {
    viewer.dispose()
  }
})

test.each(['description', 'article'] as const)(
  'F50-AC123 F50-AC278: Given only a translated %s, When the reader presses the mark, Then the text reverts and the mark turns off',
  async (target) => {
    const viewer = mountViewer(target)
    try {
      expect(snapshot(target).button.props.hidden).toBe(false)
      viewer.reply.resolve(['Starry sky'])
      await viewer.reply.promise
      expect(viewer.heading.textContent).toBe('Starry sky')
      const { status, button } = snapshot(target)
      expect(button.props.hidden).toBe(false)
      expect(status).toContain('Auto-translated from Japanese')
      expect(button.props.disabled).toBe(false)
      expect(button.props.pressed).toBe(true)
      viewer.click()
      expect(viewer.heading.textContent).toBe('星空')
      const next = snapshot(target)
      expect(next.button.props.hidden).toBe(false)
      expect(next.tree.props['data-idle']).toBeUndefined()
      expect(String(next.button)).toContain('aria-pressed="false"')
      expect(next.status).toContain('></span>')
    } finally {
      viewer.dispose()
    }
  },
)

test('F50-AC284: Given a reader who sees their first translation, When the words go, or the mark is pressed meanwhile, Then they are seen no more, and are still read out', async () => {
  for (const end of ['gone', 'pressed', 'known'] as const) {
    told.isNewsAt.mockReturnValue(end !== 'known')
    told.keepTold.mockClear()
    signals.values.length = 0
    const viewer = mountViewer()
    try {
      expect(snapshot().status).toContain('visually-hidden')
      viewer.reply.resolve(['Starry sky'])
      await viewer.reply.promise
      const { status } = snapshot()
      expect(status).toContain('Auto-translated from Japanese')
      expect(status).toContain(
        end === 'known' ? 'visually-hidden' : 'translation-words',
      )
      if (end === 'gone') snapshot().words.props.onAnimationEnd()
      else viewer.click()
      expect(snapshot().status).toContain('visually-hidden')
      expect(told.keepTold).toHaveBeenCalledTimes(end === 'known' ? 0 : 1)
    } finally {
      viewer.dispose()
      told.isNewsAt.mockReset().mockReturnValue(false)
    }
  }
})

test('F50-AC284: Given a title that is translated ahead of the page, When a wait for the page cuts the words short, Then they are seen again once it is there', async () => {
  told.isNewsAt.mockReturnValue(true)
  told.keepTold.mockClear()
  vi.useFakeTimers()
  const viewer = mountViewer()
  try {
    viewer.report({ type: 'slide:page', page: 2 })
    viewer.reply.resolve(['Starry sky'])
    await viewer.reply.promise
    expect(snapshot().status).toContain('translation-words')
    vi.advanceTimersByTime(600)
    expect(snapshot().status).toContain('Translating…')
    expect(snapshot().status).toContain('visually-hidden')
    const { id } = viewer.postMessage.mock.lastCall![0]
    viewer.report({ type: 'slide:translated', id })
    expect(snapshot().status).toContain('Auto-translated from Japanese')
    expect(snapshot().status).toContain('translation-words')
    expect(told.keepTold).not.toHaveBeenCalled()
  } finally {
    viewer.dispose()
    vi.useRealTimers()
    told.isNewsAt.mockReset().mockReturnValue(false)
  }
})

test('F50-AC123 F50-AC279: Given a textless frame and a pending title, When the title is refused, Then the mark keeps its idle place', async () => {
  const viewer = mountViewer()
  try {
    expect(snapshot().button.props.hidden).toBe(false)
    expect(snapshot().tree.props['data-idle']).toBe('')
    viewer.reply.resolve(null)
    await viewer.reply.promise
    const next = snapshot()
    expect(next.button.props.hidden).toBe(false)
    expect(next.tree.props['data-idle']).toBe('')
    expect(next.button.props.disabled).toBe(true)
    expect(next.status).toContain('></span>')
  } finally {
    viewer.dispose()
  }
})

test('F50-AC277: Given a translated page, When the next page has no text to translate, Then the mark stays visible and pressed', async () => {
  const viewer = mountViewer()
  try {
    viewer.reply.resolve(null)
    await viewer.reply.promise
    viewer.report({ type: 'slide:page', page: 2 })
    const id = viewer.postMessage.mock.lastCall![0].id
    viewer.report({ type: 'slide:translated', id })
    expect(snapshot().status).toContain('Auto-translated from Japanese')
    viewer.report({ type: 'slide:page', page: 3 })
    const request = viewer.postMessage.mock.lastCall![0]
    expect(request.type).toBe('slide:text-request')
    viewer.report({ type: 'slide:text', id: request.id, page: 3, texts: [] })
    const { tree, button } = snapshot()
    expect(button.props.hidden).toBe(false)
    expect(tree.props['data-idle']).toBeUndefined()
    expect(button.props.disabled).toBe(false)
    expect(String(button)).toContain('aria-pressed="true"')
  } finally {
    viewer.dispose()
  }
})
