import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { expect, test, vi } from 'vitest'
import { OPEN_PANEL } from '../src/share/list-title-translation'
import { watchListTitleTranslation } from '../src/share/list-title-translation-client'
import { TRANSLATION_ORIGINAL_EVENT } from '../src/share/viewer-translation-events'
import { ListTitleTranslation } from './ListTitleTranslation'
import { ListTitles } from './ListTitles'

const mount = vi.hoisted(() => vi.fn<(callback: () => void) => void>())
vi.mock('@barefootjs/client', async (original) => ({
  ...(await original<typeof import('@barefootjs/client')>()),
  onMount: mount,
}))
vi.mock('../src/share/list-title-translation-client', () => ({
  watchListTitleTranslation: vi.fn(),
}))

/** What holds a list on the top page: a tab's panel, or the one list there is. */
const PANELS = ['[role="tabpanel"]', '[data-list-panel]']
const isPanel = (list: string | null) => list !== null && PANELS.includes(list)

/** Whether the list is one that a selector names; one of panels names several. */
const named = (list: string | null) => (selector: string) =>
  list !== null &&
  (isPanel(list)
    ? selector.includes(list)
    : selector.split(/,\s*/).includes(list))

const props = {
  target: 'en',
  maxSentences: 10,
  maxSentenceChars: 100,
  maxTotalChars: 1000,
} as const

function checkViewer(notice: object | null) {
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ListTitleTranslation(props),
    dispose,
  }))
  try {
    if (!isValidElement(tree)) throw new Error('Missing translation row')
    const row = tree.children[0]
    if (!isValidElement(row)) throw new Error('Missing notice')
    const button = row.children[1]
    if (!isValidElement(button)) throw new Error('Missing original button')
    const events: string[] = []
    const link = { focus: () => events.push('focus') }
    const grid = Object.assign(new EventTarget(), {
      querySelector: (selector: string) =>
        selector === '[data-reader-lists] .deck-card a.card-title'
          ? link
          : null,
    })
    grid.addEventListener(TRANSLATION_ORIGINAL_EVENT, () =>
      events.push('viewer'),
    )
    tree.props.ref({
      firstElementChild: notice,
      closest: (selector: string) => (selector === '.viewer' ? grid : null),
    })
    vi.mocked(watchListTitleTranslation).mockClear()
    mount.mock.lastCall![0]()
    if (!notice) {
      expect(watchListTitleTranslation).not.toHaveBeenCalled()
      return
    }
    expect(watchListTitleTranslation).toHaveBeenCalledOnce()
    const [watched, options] = vi.mocked(watchListTitleTranslation).mock
      .lastCall!
    expect(watched).toBe(grid)
    expect(options.page).toBe(grid)
    expect(options.mode).toEqual({ kind: 'viewer', notice })
    const { choice, onShown } = options
    choice.dispatch({ kind: 'shown' })
    onShown!(true)
    choice.subscribe((state) => events.push(state.kind))
    button.props.onClick()
    expect(events).toEqual(['focus', 'viewer', 'original'])
  } finally {
    dispose()
  }
}

test('F50-AC294: Given a viewer without a notice, When the island mounts, Then it does not watch the viewer as a list', () => {
  checkViewer(null)
})

test('F50-AC269 F50-AC162: Given a viewer list, When Show original is pressed, Then the first card receives focus and the same viewer and local choice receive the selection', () => {
  checkViewer({})
})

test.each([...PANELS, '.deck-grid', '.citation-list', 'compact', null])(
  'F50-AC303: Given a sibling of type %s, When the hidden marker mounts, Then it watches only a supported open list, for the page it is on',
  (list) => {
    const { tree, dispose } = createRoot((dispose) => ({
      tree: ListTitles(props),
      dispose,
    }))
    try {
      if (!isValidElement(tree)) throw new Error('Missing marker')
      expect(tree.tag).toBe('span')
      expect(tree.props.hidden).toBe(true)
      const page = new EventTarget()
      const grid = {
        matches: named(list),
        querySelector: (selector: string) =>
          list === 'compact' &&
          selector === '.deck-card a.card-cover.compact-slide'
            ? {}
            : null,
      }
      tree.props.ref({
        closest: (selector: string) => (selector === '.page' ? page : null),
        nextElementSibling: isPanel(list) ? { matches: named(list) } : grid,
        parentElement: {
          querySelector: (selector: string) =>
            selector === OPEN_PANEL ? grid : null,
        },
      })
      vi.mocked(watchListTitleTranslation).mockClear()
      mount.mock.lastCall![0]()
      if (!list) {
        expect(watchListTitleTranslation).not.toHaveBeenCalled()
        return
      }
      expect(watchListTitleTranslation).toHaveBeenCalledOnce()
      const [watched, options] = vi.mocked(watchListTitleTranslation).mock
        .lastCall!
      expect(watched).toBe(grid)
      expect(options.page).toBe(page)
      expect(options.mode).toBe(isPanel(list) ? 'timeline' : 'list')
      expect(options.onShown).toBeUndefined()
    } finally {
      dispose()
    }
  },
)
