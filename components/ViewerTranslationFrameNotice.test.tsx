import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import type { watchArticleFrameTranslation } from '../src/articles/article-frame-translation-client'
import type { watchViewerText } from '../src/share/viewer-text-translation-client'
import type { NoticeText } from '../src/share/viewer-translation-notice'
import { ViewerTranslation } from './ViewerTranslation'

const { mount, frames, text, signals } = vi.hoisted(() => ({
  mount: vi.fn<(callback: () => void) => void>(),
  frames: vi.fn<typeof watchArticleFrameTranslation>(() => () => {}),
  text: vi.fn<typeof watchViewerText>(() => () => {}),
  signals: { index: 0, values: [] as unknown[] },
}))

vi.mock('../src/articles/article-frame-translation-client', () => ({
  watchArticleFrameTranslation: frames,
}))
vi.mock('../src/share/viewer-text-translation-client', () => ({
  watchViewerText: text,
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
  frames.mockClear()
  text.mockClear()
  vi.unstubAllGlobals()
})

function snapshot(candidates: NoticeText[] = ['article-frame']) {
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
    expected: false,
    candidates,
  })
  if (!isValidElement(tree)) throw new Error('Missing translation row')
  const row = tree.children[0]
  if (!isValidElement(row)) throw new Error('Missing notice')
  return { tree, hidden: tree.props.hidden, aria: row.props['aria-hidden'] }
}

function mountViewer(candidates?: NoticeText[]) {
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin: 'https://slides.example' },
    contentWindow: { postMessage: vi.fn() },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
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
  const { tree, dispose } = createRoot((dispose) => ({
    ...snapshot(candidates),
    dispose,
  }))
  tree.props.ref({ closest: () => viewer })
  mount.mock.lastCall![0]()
  return {
    notice: frames.mock.lastCall![1].onNotice!,
    showText: () => text.mock.lastCall![1].choice.dispatch({ kind: 'shown' }),
    dispose,
  }
}

test('F50-AC225 F50-AC226: Given only an article frame, When its notice changes, Then the row shows, reserves space and collapses', () => {
  const viewer = mountViewer()
  try {
    viewer.notice('shown')
    expect(snapshot()).toMatchObject({ hidden: false, aria: 'false' })
    viewer.notice('reserved')
    expect(snapshot()).toMatchObject({ hidden: false, aria: 'true' })
    viewer.notice('hidden')
    expect(snapshot().hidden).toBe(true)
    viewer.notice('reserved')
    expect(snapshot()).toMatchObject({ hidden: false, aria: 'true' })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC39 F50-AC225: Given no candidates, When a frame reports reserved then hidden, Then the row stays collapsed throughout', () => {
  const viewer = mountViewer([])
  try {
    expect(snapshot([])).toMatchObject({ hidden: true, aria: 'true' })
    viewer.notice('reserved')
    expect(snapshot([])).toMatchObject({ hidden: true, aria: 'true' })
    viewer.notice('hidden')
    expect(snapshot([])).toMatchObject({ hidden: true, aria: 'true' })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC226: Given no candidates, When a frame reports shown, Then the row opens and the notice is visible', () => {
  const viewer = mountViewer([])
  try {
    viewer.notice('shown')
    expect(snapshot([])).toMatchObject({ hidden: false, aria: 'false' })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC225: Given translated text and a translated frame, When the frame hides, Then the text keeps the notice visible', () => {
  const viewer = mountViewer()
  try {
    viewer.notice('shown')
    viewer.showText()
    viewer.notice('hidden')
    expect(snapshot()).toMatchObject({ hidden: false, aria: 'false' })
  } finally {
    viewer.dispose()
  }
})
