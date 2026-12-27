import { expect, test } from 'vitest'
import { handleSchema } from '../share/handle'
import { deckSlugSchema } from '../decks/deck-id'
import {
  arrangeNotes,
  copyUrl,
  filterNotes,
  listPath,
  parseListQuery,
  notePath,
  type ListNote,
} from './list'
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
  marked: false,
  note: id,
  slide: { kind: 'hidden' },
  look: { kind: 'closed' },
})
const rows = [
  row('c', 'a', 4, 3),
  row('a', 'a', 6, null),
  row('b', 'a', 4, 3),
  row('d', 'b', 6, 1, 'red'),
  row('e', 'b', 8, 2, 'red'),
  row('f', 'c', 6, 2),
]
test('F48-AC93: Given interleaved decks and ties, when grouped, then newest deck comes first and page-less notes precede numbered notes', () => {
  expect(
    arrangeNotes(rows, 'slide').groups.map((g) => g.notes.map((n) => n.id)),
  ).toEqual([['d', 'e'], ['a', 'b', 'c'], ['f']])
})
test('F48-AC52: Given invalid or padded parameters, when parsed, then defaults are omitted and words round-trip', () => {
  expect(
    listPath(parseListQuery({ arrange: 'x', q: '  ', color: 'pink' })),
  ).toBe('/my/sticky-notes')
  const words = '🌱'.repeat(98) + '&+'
  const query = parseListQuery({
    arrange: 'oldest',
    q: '  ' + words + 'extra ',
    color: 'red',
  })
  expect(query).toEqual({ arrange: 'oldest', words, color: 'red' })
  const url = new URL(listPath(query), 'https://example.org')
  expect(parseListQuery(Object.fromEntries(url.searchParams))).toEqual(query)
})

test('F48-AC95: Given the current share address, when opening notes with and without pages, then only numbered notes append a page', () => {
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
  expect(copyUrl(rows[3], slide)).toBe('/@writer/current')
  expect(copyUrl(rows[0], slide)).toBe('/@writer/current/3')
  const externalUrl = 'https://external.test/deck'
  expect(copyUrl({ ...rows[0], externalUrl }, slide)).toBe(externalUrl)
})

test('F48-AC96: Given mixed notes, when color and words are combined, then both must match', () => {
  const green = { ...rows[0], note: 'Workshop' }
  const red = { ...rows[3], note: 'WORKSHOP' }
  expect(
    filterNotes(
      [green, red, rows[1]],
      parseListQuery({ q: 'shop', color: 'green' }),
    ),
  ).toEqual([green])
})

test('F48-AC56: Given readable, gone and hidden slides, when searching, then only visible fields match', () => {
  const readable: ListNote = {
    ...rows[0],
    slide: {
      kind: 'readable',
      title: 'Live slides',
      handle: handleSchema.parse('speaker'),
      slug: deckSlugSchema.parse('talk'),
      author: handleSchema.parse('presenter'),
    },
    look: {
      kind: 'open',
      deckId: null,
      slide: {
        title: 'Live slides',
        href: '/@speaker/talk',
        cover: null,
        colours: 'mikan',
        under: { name: 'Hanako', href: null },
        ownCover: false,
        previewPages: [],
      },
    },
  }
  const gone: ListNote = {
    ...rows[1],
    slide: { kind: 'gone', title: 'Old slides', author: 'Former' },
  }
  const hidden = { ...rows[2], note: 'My Memo' }
  const search = (q: string) =>
    filterNotes([readable, gone, hidden], parseListQuery({ q }))
  expect(search('SLIDES')).toEqual([readable, gone])
  expect(search('SPEAKER')).toEqual([readable])
  expect(search('PRESENTER')).toEqual([readable])
  // The name that the list shows, too.
  expect(search('hanako')).toEqual([readable])
  expect(search('former')).toEqual([gone])
  expect(search('memo')).toEqual([hidden])
  expect(search('unrelated')).toEqual([])
})

test('F48-AC97: Given notes across Tokyo midnight, when sorted by time, then dates and notes follow the direction with stable ties', () => {
  const midnight = Date.parse('2026-12-08T00:00:00+09:00') / 1000
  const before = row('prior', 'a', midnight - 1, null)
  const first = row('a', 'b', midnight, null)
  const tied = row('b', 'a', midnight, 1)
  const after = row('later', 'a', midnight + 1, 2)
  const notes = [after, tied, before, first]
  expect(arrangeNotes(notes, 'newest')).toEqual({
    kind: 'newest',
    sections: [
      { key: '2026-12-08', notes: [after, first, tied] },
      { key: '2026-12-07', notes: [before] },
    ],
  })
  expect(arrangeNotes(notes, 'oldest')).toEqual({
    kind: 'oldest',
    sections: [
      { key: '2026-12-07', notes: [before] },
      { key: '2026-12-08', notes: [first, tied, after] },
    ],
  })
})

test('F48-AC97: Given notes of different colors, when arranged by color, then nonempty palette sections contain newest notes first', () => {
  expect(arrangeNotes(rows, 'color')).toEqual({
    kind: 'color',
    sections: [
      { key: 'red', notes: [rows[4], rows[3]] },
      { key: 'green', notes: [rows[1], rows[5], rows[2], rows[0]] },
    ],
  })
})

test('F48-AC97: Given no notes or one note, when arranged, then only populated sections exist', () => {
  expect(arrangeNotes([], 'slide').groups).toEqual([])
  for (const kind of ['newest', 'oldest', 'color'] as const)
    expect(arrangeNotes([], kind)).toEqual({ kind, sections: [] })
  expect(arrangeNotes([rows[0]], 'slide').groups).toEqual([
    { latest: rows[0], notes: [rows[0]] },
  ])
})

test('F48-AC56: Given a deck author shown as @handle, when searching with or without the @, then the note matches', () => {
  const handle = handleSchema.parse('writer')
  const note: ListNote = {
    ...row('a', 'a', 1, 1),
    note: 'memo',
    slide: {
      kind: 'readable',
      handle,
      author: handle,
      title: 'Title',
      slug: deckSlugSchema.parse('current'),
    },
  }
  for (const words of ['writer', '@writer', '@WRITER'])
    expect(
      filterNotes([note], { arrange: 'slide', words, color: null }),
    ).toEqual([note])
  expect(
    filterNotes([note], { arrange: 'slide', words: '@other', color: null }),
  ).toEqual([])
})
