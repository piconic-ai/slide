import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  areAway,
  putAway,
  watchAway,
} from '../src/sticky-notes/notes-away-client'
import { NotesAway } from './NotesAway'

vi.mock('../src/sticky-notes/notes-away-client')
beforeEach(() => {
  vi.mocked(areAway).mockReturnValue(false)
  vi.mocked(watchAway).mockReturnValue(vi.fn())
})
afterEach(() => vi.resetAllMocks())

function* elements(node: unknown): Generator<JSXNode> {
  if (Array.isArray(node)) for (const child of node) yield* elements(child)
  else if (isValidElement(node)) {
    yield node
    yield* elements(node.children)
  }
}
const draw = (given: Partial<Parameters<typeof NotesAway>[0]> = {}) =>
  createRoot(() =>
    NotesAway({ lang: 'ja', hasNotes: true, ...given }),
  ) as unknown as JSXNode

test('F48-AC122: Given slides with notes or without, When the menu is drawn, Then it puts away what is out, brings out what is away, and has neither where there is nothing', () => {
  expect(String(draw())).toMatch(/>\s*付箋をしまう\s*</)
  expect(String(draw({ lang: 'en' }))).toMatch(/>\s*Put notes away\s*</)
  expect(String(draw({ hasNotes: false }))).toMatch(/^<div[^>]*hidden/)
  vi.mocked(areAway).mockReturnValue(true)
  expect(String(draw())).toMatch(/>\s*付箋を出す\s*</)
  expect(String(draw({ lang: 'en' }))).toMatch(/>\s*Show notes\s*</)
})

test('F48-AC122: Given the menu, When its entry is pressed, Then the notes are put away, the menu closes, and its button has the focus', () => {
  const summary = { focus: vi.fn() }
  const menu = { removeAttribute: vi.fn(), querySelector: () => summary }
  const drawn = draw()
  const viewer = new EventTarget()
  drawn.props.ref({ closest: () => viewer })
  const button = [...elements(drawn)].find(({ props }) => props.onClick)!
  button.props.onClick({ currentTarget: { closest: () => menu } })
  expect(putAway).toHaveBeenCalledExactlyOnceWith(true, true)
  expect(menu.removeAttribute).toHaveBeenCalledExactlyOnceWith('open')
  expect(summary.focus).toHaveBeenCalledOnce()
  vi.mocked(watchAway).mock.lastCall![0]({ isAway: true, isAsked: true })
  button.props.onClick({ currentTarget: { closest: () => null } })
  expect(putAway).toHaveBeenLastCalledWith(false, true)
})
