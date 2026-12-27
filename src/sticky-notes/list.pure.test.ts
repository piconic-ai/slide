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
const ids = (notes: readonly ListNote[]) => notes.map(({ id }) => id).join('')

test('F48-AC95: Given notes of three slides and ties, when arranged by slide, then the notes of a slide stand together page after page, and the slide with the newest note is first', () => {
  expect(ids(arrangeNotes(rows, 'slide'))).toBe('deabcf')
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

test('F48-AC93: Given the current share address, when opening notes with and without pages, then only numbered notes append a page', () => {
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

test('F48-AC94: Given mixed notes, when color and words are combined, then both must match', () => {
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
  expect(search('former')).toEqual([gone])
  expect(search('memo')).toEqual([hidden])
  expect(search('unrelated')).toEqual([])
})

test('F48-AC95: Given notes made at different times, when arranged by time or by color, then ties keep one order and the palette leads', () => {
  expect(ids(arrangeNotes(rows, 'newest'))).toBe('eadfbc')
  expect(ids(arrangeNotes(rows, 'oldest'))).toBe('bcadfe')
  // red, then green, and in each the newest first
  expect(ids(arrangeNotes(rows, 'color'))).toBe('edafbc')
  expect(ids(rows)).toBe('cabdef')
})

test.each(['slide', 'newest', 'oldest', 'color'] as const)(
  'F48-AC95: Given no notes or one, when arranged by %s, then nothing is made up',
  (arrange) => {
    expect(arrangeNotes([], arrange)).toEqual([])
    expect(arrangeNotes([rows[0]], arrange)).toEqual([rows[0]])
  },
)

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
