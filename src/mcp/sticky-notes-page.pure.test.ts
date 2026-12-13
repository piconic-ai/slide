import { expect, test } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import {
  decodeNoteCursor,
  notesPage,
  stickyNoteView,
} from './sticky-notes-page'

test.each([0, 1, 50, 51, 101])(
  'F48-AC83: Given %i notes with tied dates, When paging, Then every note appears once in creation order',
  (count) => {
    const rows = Array.from({ length: count }, (_, n) => ({
      id: String(n).padStart(3, '0'),
      createdAt: n < 60 ? 2 : 1,
    }))
    let page = notesPage([...rows].reverse(), null)
    const seen = [...page.notes]
    expect(seen.length).toBe(Math.min(50, count))
    while (page.nextCursor) {
      const cursor = decodeNoteCursor(page.nextCursor)
      if (!cursor) throw new Error('Invalid continuation')
      page = notesPage(
        [
          ...rows.filter((row) => row.id !== cursor.id),
          { id: 'new', createdAt: 3 },
        ],
        cursor,
      )
      seen.push(...page.notes)
      expect(seen.length).toBeLessThanOrEqual(count)
    }
    expect(seen).toEqual(rows)
  },
)

test.each([
  '',
  'a'.repeat(1501),
  '+/=',
  Buffer.from('null').toString('base64url'),
  Buffer.from('{"id":"x","createdAt":-1}').toString('base64url'),
  Buffer.from('{"id":1,"createdAt":2}').toString('base64url'),
])(
  'F48-AC83: Given a malformed cursor, When decoding, Then it is rejected',
  (text) => {
    expect(decodeNoteCursor(text)).toBeNull()
  },
)

const origin = 'https://slide.example'
const row = {
  id: 'memo',
  deckId: 'talk',
  page: null,
  note: '<b>My memo</b>',
  color: 'red',
  createdAt: 10,
  updatedAt: 20,
  look: { kind: 'closed' },
} as const
const memo = {
  page: null,
  note: row.note,
  color: 'red',
  createdAt: '1970-01-01T00:00:10.000Z',
  updatedAt: '1970-01-01T00:00:20.000Z',
}

test.each([
  [null, ''],
  [1, ''],
  [12, '/12'],
] as const)(
  'F48-AC45: Given a readable deck with page %s, When exported, Then its absolute copy URL and current credits are returned',
  (page, suffix) => {
    const handle = handleSchema.parse('alice')
    const slide = {
      kind: 'readable',
      handle,
      author: handle,
      slug: deckSlugSchema.parse('talk'),
      title: 'Talk',
    } as const
    expect(stickyNoteView(origin, { ...row, page, slide })).toEqual({
      ...memo,
      page,
      url: origin + '/@alice/talk' + suffix,
      title: 'Talk',
      author: '@alice',
      readable: true,
    })
  },
)

test('F48-AC45: Given an external slide, When exported, Then the original URL and credits accompany the memo', () => {
  const { deckId, ...fields } = row
  const externalUrl = 'https://talk.example/deck'
  expect(
    stickyNoteView(origin, {
      ...fields,
      externalUrl,
      slide: {
        kind: 'readable',
        path: '/view/talk',
        title: 'Talk',
        author: 'Speaker',
      },
    }),
  ).toEqual({
    ...memo,
    url: externalUrl,
    title: 'Talk',
    author: 'Speaker',
    readable: true,
  })
})

test('F48-AC81: Given a hidden slide, When exported, Then its details are withheld and the memo is preserved', () => {
  expect(stickyNoteView(origin, { ...row, slide: { kind: 'hidden' } })).toEqual(
    { ...memo, url: null, title: null, author: null, readable: false },
  )
})
test('F48-AC82: Given a gone slide, When exported, Then its saved credits and memo are preserved', () => {
  expect(
    stickyNoteView(origin, {
      ...row,
      slide: { kind: 'gone', title: 'Snapshot', author: 'alice' },
    }),
  ).toEqual({
    ...memo,
    url: null,
    title: 'Snapshot',
    author: '@alice',
    readable: false,
  })
})
