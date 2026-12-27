import { expect, test } from 'vitest'
import { stickyText } from './viewer-text'
import {
  byPage,
  noteOnPage,
  readViewerNotes,
  viewerNoteOf,
  type ViewerNote,
} from './viewer-list'

const base = {
  id: 'a',
  page: 2,
  color: 'red',
  note: 'memo',
  marked: true,
  createdAt: 10,
} satisfies ViewerNote
test('F48-AC63 Given a list response, when reading it, then only deck notes with valid page and color are accepted', () => {
  const row = { ...base, kind: 'deck' }
  expect(readViewerNotes({ notes: [row] })).toEqual([row])
  for (const invalid of [
    { page: 0 },
    { kind: 'external' },
    { color: 'blue' },
    { marked: undefined },
  ])
    expect(() => readViewerNotes({ notes: [{ ...row, ...invalid }] })).toThrow()
})

test('F48-AC14 Given external notes, when read for the viewer, then they have no page and only the external response shape is accepted', () => {
  const { page, ...fields } = base
  const row = { ...fields, kind: 'external' }
  const notes = readViewerNotes({ notes: [row] }, true)
  expect(notes).toEqual([{ ...row, page: null }])
  expect(() => readViewerNotes({ notes: [{ ...row, page }] }, true)).toThrow()
  expect(() =>
    readViewerNotes({ notes: [{ ...base, kind: 'deck' }] }, true),
  ).toThrow()
})

test('F48-AC105, F48-AC137: Given the notes that the service has, When a page is made with them, Then it is given what it shows, and no page for slides of another site', () => {
  const { page, ...fields } = base
  const view = { ...fields, updatedAt: 20 }
  expect(viewerNoteOf({ ...view, kind: 'deck', page })).toEqual(base)
  expect(viewerNoteOf({ ...view, kind: 'external' })).toEqual({
    ...base,
    page: null,
  })
})

test('F48-AC4: Given notes on known and unknown pages, when opening a page, then only its own note is selected', () => {
  const unknown = { ...base, page: null }
  const notes = [base, unknown]
  expect(noteOnPage(notes, null)).toBe(unknown)
  expect(noteOnPage(notes, 2)).toBe(base)
  expect(noteOnPage(notes, 1)).toBeNull()
})

test.each([
  ['ja', '12 ページの付箋へ', '3・4 ページの付箋へ', '3・4・5 ページの付箋へ'],
  [
    'en',
    'To the note on page 12',
    'To the notes on pages 3, 4',
    'To the notes on pages 3, 4, 5',
  ],
] as const)(
  'F48-AC121: names single and grouped tabs in %s',
  (lang, one, two, three) => {
    expect(stickyText[lang].tab(12)).toBe(one)
    expect(stickyText[lang].tabs([12])).toBe(one)
    expect(stickyText[lang].tabs([3, 4])).toBe(two)
    expect(stickyText[lang].tabs([3, 4, 5])).toBe(three)
  },
)

test('F48-AC112: Given notes on several pages, When they are put in order, Then they stand by page, those without one first, and then as they were stuck', () => {
  const on = (page: number | null, createdAt: number) => ({
    ...base,
    id: `${page} at ${createdAt}`,
    page,
    createdAt,
  })
  expect(
    [on(3, 5), on(2, 9), on(3, 4), on(null, 8)]
      .sort(byPage)
      .map(({ id }) => id),
  ).toEqual(['null at 8', '2 at 9', '3 at 4', '3 at 5'])
})
