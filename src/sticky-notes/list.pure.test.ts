import { MAX_SHOT_PAGE } from '../covers/shot'
import { expect, test } from 'vitest'
import { handleSchema } from '../share/handle'
import { deckSlugSchema } from '../decks/deck-id'
import {
  arrangeNotes,
  copyUrl,
  filterNotes,
  listPath,
  noteLook,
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
test('F48-AC54: Given interleaved decks and ties, when grouped, then newest deck comes first and page-less notes precede numbered notes', () => {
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

test('F48-AC49: Given the current share address, when opening notes with and without pages, then only numbered notes append a page', () => {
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

test('F48-AC55: Given mixed notes, when color and words are combined, then both must match', () => {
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

test('F48-AC57: Given notes across Tokyo midnight, when sorted by time, then dates and notes follow the direction with stable ties', () => {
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

test('F48-AC57: Given notes of different colors, when arranged by color, then nonempty palette sections contain newest notes first', () => {
  expect(arrangeNotes(rows, 'color')).toEqual({
    kind: 'color',
    sections: [
      { key: 'red', notes: [rows[4], rows[3]] },
      { key: 'green', notes: [rows[1], rows[5], rows[2], rows[0]] },
    ],
  })
})

test('F48-AC57: Given no notes or one note, when arranged, then only populated sections exist', () => {
  expect(arrangeNotes([], 'slide').groups).toEqual([])
  for (const kind of ['newest', 'oldest', 'color'] as const)
    expect(arrangeNotes([], kind)).toEqual({ kind, sections: [] })
  expect(arrangeNotes([rows[0]], 'slide').groups).toEqual([
    { latest: rows[0], notes: [rows[0]] },
  ])
})

test.each([1, MAX_SHOT_PAGE, MAX_SHOT_PAGE + 1, null])(
  'F48-AC54: Given deck page %s, when building the look, then supported pages show a shot and other pages show the cover',
  (page) => {
    const deploymentId = '122043dc-c4f4-48cf-9d48-f600038f6780'
    const cover = {
      kind: 'image',
      url: 'https://d-' + deploymentId + '.example.org/my%20cover.png',
    }
    expect(
      noteLook({
        kind: 'deck',
        deploymentId,
        contentBase: new URL('https://example.org'),
        coverPath: 'my cover.png',
        page,
        avatarUrl: '/avatar',
      }),
    ).toEqual({
      kind: 'open',
      cover,
      author: { kind: 'picture', url: '/avatar' },
      pageImage:
        page === null || page > MAX_SHOT_PAGE
          ? cover
          : {
              kind: 'image',
              url: '/covers/' + deploymentId + '/' + page + '.jpg',
            },
    })
  },
)

test('F48-AC54: Given an external slide, when building the look, then listing covers or title faces appear in both places', () => {
  for (const listingId of [42, null]) {
    const cover =
      listingId === null
        ? { kind: 'title' }
        : { kind: 'image', url: '/covers/external-talk/42' }
    expect(noteLook({ kind: 'external', listingId })).toEqual({
      kind: 'open',
      cover,
      pageImage: cover,
      author: { kind: 'initial' },
    })
  }
})

test.each(['gone', 'hidden'] as const)(
  'F48-AC28 / F48-AC29: Given a %s slide, when building the look, then no image or avatar is exposed',
  (kind) => {
    expect(noteLook({ kind })).toEqual({ kind: 'closed' })
  },
)

test('F48-AC54: Given no content base, when building a deck look, then a named cover falls back to the title, a page keeps its image, and the author keeps their picture', () => {
  expect(
    noteLook({
      kind: 'deck',
      deploymentId: 'unused',
      contentBase: null,
      coverPath: 'cover.png',
      page: 2,
      avatarUrl: '/avatar',
    }),
  ).toEqual({
    kind: 'open',
    cover: { kind: 'title' },
    pageImage: { kind: 'image', url: '/covers/unused/2.jpg' },
    author: { kind: 'picture', url: '/avatar' },
  })
  expect(
    noteLook({
      kind: 'deck',
      deploymentId: 'unused',
      contentBase: null,
      coverPath: null,
      page: null,
      avatarUrl: null,
    }),
  ).toEqual({
    kind: 'open',
    cover: { kind: 'image', url: '/covers/unused.jpg' },
    pageImage: { kind: 'image', url: '/covers/unused.jpg' },
    author: { kind: 'initial' },
  })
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
