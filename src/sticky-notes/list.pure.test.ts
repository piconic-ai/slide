import { expect, test } from 'vitest'
import { handleSchema } from '../share/handle'
import { deckSlugSchema } from '../decks/deck-id'
import { colorFilter, groupNotes, notePath, type ListNote } from './list'
const row = (
  id: string,
  deckId: string,
  createdAt: number,
  page: number | null,
  color: ListNote['color'] = 'green',
): ListNote => ({
  id,
  deckId,
  createdAt,
  page,
  color,
  note: id,
  slide: { kind: 'hidden' },
})
const rows = [
  row('c', 'a', 4, 3),
  row('a', 'a', 6, null),
  row('b', 'a', 4, 3),
  row('d', 'b', 6, 1, 'red'),
  row('e', 'b', 8, 2, 'red'),
  row('f', 'c', 6, 2),
]
test('F48-AC10: Given interleaved decks and ties, when grouped, then newest deck comes first and page-less notes precede numbered notes', () => {
  expect(groupNotes(rows, null).map((g) => g.notes.map((n) => n.id))).toEqual([
    ['d', 'e'],
    ['a', 'b', 'c'],
    ['f'],
  ])
})
test('F48-AC11: Given a color query, when grouping, then only matching notes and nonempty groups remain and unknown colors show all', () => {
  expect(
    groupNotes(
      [...rows, row('extra', 'a', 9, 1, 'red')],
      colorFilter('green'),
    ).map((g) => g.notes.map((n) => n.id)),
  ).toEqual([['a', 'b', 'c'], ['f']])
  expect(groupNotes(rows, colorFilter('pink'))).toEqual(groupNotes(rows, null))
})
test('F48-AC12 F48-AC13: Given the current share address, when opening notes with and without pages, then only numbered notes append a page', () => {
  const handle = handleSchema.parse('writer')
  const slide = {
    kind: 'readable',
    handle,
    author: handle,
    title: 'Title',
    slug: deckSlugSchema.parse('current'),
  } as const
  expect(notePath(slide, null)).toBe('/@writer/current')
  expect(notePath(slide, 7)).toBe('/@writer/current/7')
})
