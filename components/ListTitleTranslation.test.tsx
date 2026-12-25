import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { expect, test, vi } from 'vitest'
import { LIST_PANEL, OPEN_PANEL } from '../src/share/list-title-translation'
import { watchListTitleTranslation } from '../src/share/list-title-translation-client'
import { TRANSLATION_ORIGINAL_EVENT } from '../src/share/viewer-translation-events'
import { ListTitleTranslation } from './ListTitleTranslation'

const mount = vi.hoisted(() => vi.fn<(callback: () => void) => void>())
vi.mock('@barefootjs/client', async (original) => ({
  ...(await original<typeof import('@barefootjs/client')>()),
  onMount: mount,
}))
vi.mock('../src/share/list-title-translation-client', () => ({
  watchListTitleTranslation: vi.fn(),
}))

function checkList(list: string | null, linkSelector: string | null) {
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ListTitleTranslation({
      viewer: list === '.viewer',
      target: 'en',
      maxSentences: 10,
      maxSentenceChars: 100,
      maxTotalChars: 1000,
    }),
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
      matches: (selector: string) =>
        list !== null &&
        (selector === list || selector.split(/,\s*/).includes(list)),
      querySelector: (selector: string) =>
        linkSelector && selector.split(/,\s*/).includes(linkSelector)
          ? link
          : null,
    })
    grid.addEventListener(TRANSLATION_ORIGINAL_EVENT, () =>
      events.push('viewer'),
    )
    const timeline = list === LIST_PANEL
    const parentElement = {
      querySelector: (selector: string) =>
        selector === OPEN_PANEL ? grid : null,
    }
    const hidden = { matches: (selector: string) => selector === list }
    const notice = list === '.viewer' && !linkSelector ? null : {}
    tree.props.ref({
      firstElementChild: notice,
      closest: (selector: string) => (selector === '.viewer' ? grid : null),
      nextElementSibling: timeline ? hidden : grid,
      parentElement,
    })
    vi.mocked(watchListTitleTranslation).mockClear()
    mount.mock.lastCall![0]()
    if (!notice || (!list && !linkSelector)) {
      expect(watchListTitleTranslation).not.toHaveBeenCalled()
      return
    }
    expect(watchListTitleTranslation).toHaveBeenCalledOnce()
    const [watched, options] = vi.mocked(watchListTitleTranslation).mock
      .lastCall!
    expect(watched).toBe(grid)
    if (list === '.viewer')
      expect(options.mode).toEqual({ kind: 'viewer', notice })
    else expect(options.mode).toBe(timeline ? 'timeline' : 'list')
    const { choice, onShown } = options
    choice.dispatch({ kind: 'shown' })
    onShown(true)
    choice.subscribe((state) => events.push(state.kind))
    button.props.onClick()
    if (list === '.viewer')
      expect(events).toEqual(['focus', 'viewer', 'original'])
    else expect(events).toEqual(['focus', 'original'])
  } finally {
    dispose()
  }
}

test('F50-AC161: Given a viewer without a notice, When the island mounts, Then it does not watch the viewer as a list', () => {
  checkList('.viewer', null)
})

test('F50-AC159 F50-AC162: Given a viewer list, When Show original is pressed, Then the first card receives focus and the same viewer and local choice receive the selection', () => {
  checkList('.viewer', '[data-reader-lists] .deck-card a.card-title')
})

test.each(['.deck-grid', '.followed-community-list'])(
  'F50-AC140 F50-AC143: Given a translated %s, When Show original is pressed, Then the first card receives focus before the notice disappears',
  (list) => checkList(list, '.deck-card a.card-title'),
)

test('F50-AC150: Given a group of compact grids, When Show original is pressed, Then the first cover link receives focus before the notice disappears', () => {
  checkList(null, '.deck-card a.card-cover.compact-slide')
})

test('F50-AC150: Given a sibling with neither a grid nor a cover link, When the notice mounts, Then the translation client stays inactive', () => {
  checkList(null, null)
})

test('F50-AC153: Given a hidden first panel, When the shared notice mounts, Then it watches and focuses only the open timeline', () => {
  checkList(LIST_PANEL, '.timeline-card-body a.card-cover')
})
