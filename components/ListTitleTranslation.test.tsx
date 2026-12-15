import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { expect, test, vi } from 'vitest'
import { watchListTitleTranslation } from '../src/share/list-title-translation-client'
import { ListTitleTranslation } from './ListTitleTranslation'

const mount = vi.hoisted(() => vi.fn<(callback: () => void) => void>())
vi.mock('@barefootjs/client', async (original) => ({
  ...(await original<typeof import('@barefootjs/client')>()),
  onMount: mount,
}))
vi.mock('../src/share/list-title-translation-client', () => ({
  watchListTitleTranslation: vi.fn(),
}))

test.each(['.deck-grid', '.followed-community-list'])(
  'F50-AC140 F50-AC143: Given a translated %s, When Show original is pressed, Then the first card receives focus before the notice disappears',
  (list) => {
    const { tree, dispose } = createRoot((dispose) => ({
      tree: ListTitleTranslation({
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
      const grid = {
        matches: (selector: string) => selector.split(/,\s*/).includes(list),
        querySelector: (selector: string) =>
          selector === '.deck-card a.card-title' ? link : null,
      }
      tree.props.ref({ nextElementSibling: grid })
      vi.mocked(watchListTitleTranslation).mockClear()
      mount.mock.lastCall![0]()
      expect(watchListTitleTranslation).toHaveBeenCalledOnce()
      const { choice, onShown } = vi.mocked(watchListTitleTranslation).mock
        .lastCall![1]
      choice.dispatch({ kind: 'shown' })
      onShown(true)
      choice.subscribe((state) => events.push(state.kind))
      button.props.onClick()
      expect(events).toEqual(['focus', 'original'])
    } finally {
      dispose()
    }
  },
)
