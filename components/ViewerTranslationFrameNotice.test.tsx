import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import type { watchArticleFrameTranslation } from '../src/articles/article-frame-translation-client'
import type { watchViewerText } from '../src/share/viewer-text-translation-client'
import {
  TRANSLATED_AROUND_EVENT,
  TRANSLATED_PAGE_EVENT,
} from '../src/share/viewer-translation-events'
import type { NoticeText } from '../src/share/viewer-translation-notice'
import { IN_READERS_LANGUAGE } from '../src/share/words-switch'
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
vi.mock('../src/share/translation-told-client', () => ({
  isNewsAt: () => false,
  keepTold() {},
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
    label: 'Automatic translation',
    expected: false,
    candidates,
  })
  if (!isValidElement(tree)) throw new Error('Missing translation mark')
  const [button, status] = tree.children
  if (!isValidElement(button)) throw new Error('Missing translation switch')
  return {
    tree,
    hidden: button.props.hidden,
    idle: tree.props['data-idle'],
    pressed: button.props.pressed,
    disabled: button.props.disabled,
    status: String(status),
  }
}

function mountViewer(
  candidates?: NoticeText[],
  /** What is there before the mark is at work. */
  before?: 'page' | 'around',
) {
  const frame = Object.assign(new EventTarget(), {
    dataset: { origin: 'https://slides.example' },
    contentWindow: { postMessage: vi.fn() },
    hasAttribute: () => false,
    toggleAttribute: vi.fn(),
  })
  const viewer = Object.assign(new EventTarget(), {
    querySelector: (selector: string) =>
      selector === 'iframe#deck[data-share]' ||
      (before === 'page' &&
        selector.startsWith('.viewer-article img[data-cover] + img')) ||
      (before !== undefined && selector === IN_READERS_LANGUAGE)
        ? frame
        : null,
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
  const [button] = tree.children
  return {
    press: () => isValidElement(button) && button.props.onClick(),
    translatePage: () => viewer.dispatchEvent(new Event(TRANSLATED_PAGE_EVENT)),
    translateAround: () =>
      viewer.dispatchEvent(new Event(TRANSLATED_AROUND_EVENT)),
    notice: frames.mock.lastCall![1].onNotice!,
    showText: () => text.mock.lastCall![1].choice.dispatch({ kind: 'shown' }),
    dispose,
  }
}

test('F50-AC279 F50-AC226: Given only an article frame, When its notice changes, Then the mark stays on after the first translation', () => {
  const viewer = mountViewer()
  try {
    for (const state of ['shown', 'reserved', 'hidden', 'reserved'] as const) {
      viewer.notice(state)
      expect(snapshot()).toMatchObject({
        hidden: false,
        idle: undefined,
        pressed: true,
        disabled: false,
        status: expect.stringContaining('Auto-translated from Japanese'),
      })
    }
  } finally {
    viewer.dispose()
  }
})

test('F50-AC279: Given no candidates, When a frame reports reserved then hidden, Then the mark stays hidden throughout', () => {
  const viewer = mountViewer([])
  try {
    const absent = {
      hidden: true,
      idle: undefined,
      status: expect.not.stringContaining('Auto-translated from Japanese'),
    }
    expect(snapshot([])).toMatchObject(absent)
    viewer.notice('reserved')
    expect(snapshot([])).toMatchObject(absent)
    viewer.notice('hidden')
    expect(snapshot([])).toMatchObject(absent)
  } finally {
    viewer.dispose()
  }
})

test('F50-AC226: Given no candidates, When a frame reports shown, Then the mark turns on', () => {
  const viewer = mountViewer([])
  try {
    viewer.notice('shown')
    expect(snapshot([])).toMatchObject({
      hidden: false,
      idle: undefined,
      pressed: true,
      disabled: false,
      status: expect.stringContaining('Auto-translated from Japanese'),
    })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC279: Given translated text and a translated frame, When the frame hides, Then the mark stays on', () => {
  const viewer = mountViewer()
  try {
    viewer.notice('shown')
    viewer.showText()
    viewer.notice('hidden')
    expect(snapshot()).toMatchObject({
      hidden: false,
      idle: undefined,
      pressed: true,
      disabled: false,
      status: expect.stringContaining('Auto-translated from Japanese'),
    })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC296 F50-AC226: Given slides and words in the language of the reader, When only a page of other slides in the article is translated, Then the mark turns on, and leads back to the original', () => {
  const viewer = mountViewer([])
  try {
    expect(snapshot([]).hidden).toBe(true)
    viewer.translatePage()
    const shown = { hidden: false, idle: undefined, disabled: false }
    expect(snapshot([])).toMatchObject({ ...shown, pressed: true })
    viewer.press()
    expect(snapshot([])).toMatchObject({ ...shown, pressed: false })
    viewer.press()
    viewer.translatePage()
    expect(snapshot([])).toMatchObject({ ...shown, pressed: true })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC296: Given a page of other slides that was translated before the mark is at work, When it is, Then the mark is on', () => {
  const viewer = mountViewer([], 'page')
  try {
    expect(snapshot([])).toMatchObject({ hidden: false, pressed: true })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC279 F50-AC296: Given a page of other slides that may be translated, When it is not yet and when it is, Then the place of the mark is kept from the start, and the mark comes into it', () => {
  const candidates: NoticeText[] = ['article-page']
  const viewer = mountViewer(candidates)
  try {
    const place = { hidden: false, idle: '', disabled: true }
    expect(snapshot(candidates)).toMatchObject(place)
    viewer.translatePage()
    const mark = { hidden: false, idle: undefined, disabled: false }
    expect(snapshot(candidates)).toMatchObject({ ...mark, pressed: true })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC314: Given slides and words in the language of the reader, When a cover or a name around them comes in it, Then the mark turns on without a word, and leads back to the original', () => {
  const viewer = mountViewer([])
  try {
    expect(snapshot([]).hidden).toBe(true)
    viewer.translateAround()
    const shown = {
      hidden: false,
      idle: undefined,
      disabled: false,
      status: expect.not.stringContaining('Auto-translated from Japanese'),
    }
    expect(snapshot([])).toMatchObject({ ...shown, pressed: true })
    viewer.press()
    expect(snapshot([])).toMatchObject({ ...shown, pressed: false })
    // A list that is read again does not choose for the reader.
    viewer.translateAround()
    expect(snapshot([])).toMatchObject({ ...shown, pressed: false })
    viewer.press()
    expect(snapshot([])).toMatchObject({ ...shown, pressed: true })
  } finally {
    viewer.dispose()
  }
})

test('F50-AC314: Given a list that came before the mark is at work, When it is, Then the mark is on without a word', () => {
  const viewer = mountViewer([], 'around')
  try {
    expect(snapshot([])).toMatchObject({
      hidden: false,
      pressed: true,
      status: expect.not.stringContaining('Auto-translated from Japanese'),
    })
  } finally {
    viewer.dispose()
  }
})
