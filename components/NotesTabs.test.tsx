import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { beforeEach, expect, test, vi } from 'vitest'
import {
  connectNotesTab,
  showNotes,
} from '../src/sticky-notes/notes-tab-client'
import { NotesTabs } from './NotesTabs'

vi.mock('../src/sticky-notes/notes-tab-client')
beforeEach(() => vi.resetAllMocks())

function* elements(node: unknown): Generator<JSXNode> {
  if (Array.isArray(node)) for (const child of node) yield* elements(child)
  else if (isValidElement(node)) {
    yield node
    yield* elements(node.children)
  }
}
const draw = (given: Partial<Parameters<typeof NotesTabs>[0]> = {}) =>
  createRoot(() =>
    NotesTabs({ lang: 'ja', hasNotes: true, ...given }),
  ) as unknown as JSXNode

test('F48-AC153, F48-AC130: Given slides with notes or without, When their page is drawn, Then there are two tabs, the words chosen, in either language, and none without notes', () => {
  const tabs = (lang: 'ja' | 'en') =>
    [...String(draw({ lang })).matchAll(/<button([^>]*)>\s*([^<]*?)\s*</g)].map(
      ([, attributes, name]) => [
        name,
        /aria-selected="(\w+)"/.exec(attributes!)![1],
        /aria-controls="([\w-]+)"/.exec(attributes!)![1],
      ],
    )
  expect(tabs('ja')).toEqual([
    ['概要', 'true', 'slide-about'],
    ['付箋', 'false', 'slide-notes'],
  ])
  expect(tabs('en').map(([name]) => name)).toEqual(['About', 'Notes'])
  expect(String(draw())).not.toMatch(/^<div[^>]*hidden/)
  expect(String(draw({ hasNotes: false }))).toMatch(/^<div[^>]*hidden/)
})

test('F48-AC154, F48-AC155: Given the tabs, When one is chosen, a note is stuck, the last is deleted and brought back, Then the notes are shown for as long as they are chosen and there are any', async () => {
  const row = {} as HTMLElement
  const drawn = draw()
  drawn.props.ref(row)
  const { choose, hasNotes } = vi.mocked(connectNotesTab).mock.lastCall![1]
  const shown = async () => {
    await Promise.resolve()
    expect(vi.mocked(showNotes).mock.lastCall![0]).toBe(row)
    return vi.mocked(showNotes).mock.lastCall![1]
  }
  expect(await shown()).toBe(false)
  const [about, notes] = [...elements(drawn)].filter(
    ({ props }) => props.onClick,
  )
  notes!.props.onClick()
  expect(await shown()).toBe(true)
  about!.props.onClick()
  expect(await shown()).toBe(false)
  choose(true)
  expect(await shown()).toBe(true)
  hasNotes(false)
  expect(await shown()).toBe(false)
  hasNotes(true)
  expect(await shown()).toBe(true)
})
