import { expect, test } from 'vitest'
import {
  editBody,
  pageMarks,
  readViewerNotes,
  targetPage,
  type ViewerNote,
} from './viewer-list'
import { stickyText } from './viewer-text'

const base = {
  id: 'a',
  page: 2,
  color: 'red',
  note: 'memo',
  createdAt: 10,
} satisfies ViewerNote
test('F48-AC6/AC13 Given unsorted notes including a page-less note, when building marks, then page and creation order apply and the page-less jump opens page one', () => {
  const none = { ...base, id: 'none', page: null }
  const first = { ...base, id: 'first', page: 1 }
  const later = { ...base, id: 'later', createdAt: 11 }
  const third = { ...base, id: 'third', createdAt: 12 }
  const fourth = { ...base, id: 'fourth', createdAt: 13 }
  expect(pageMarks([fourth, first, third, later, none, base])).toEqual([
    { page: 1, count: 1, dots: [first] },
    { page: 2, count: 4, dots: [base, later, third] },
    { page: null, count: 1, dots: [none] },
  ])
  expect(targetPage(none)).toBe(1)
  expect(targetPage(base)).toBe(2)
})
test.each([
  ['ja', '2 ページの付箋 2 枚', 'ページなしの付箋 1 枚'],
  ['en', 'Page 2, 2 sticky notes', 'No page, 1 sticky note'],
] as const)(
  'F48-AC6/AC24 Given %s, when naming a mark, then it includes the page and count',
  (lang, page, none) => {
    const t = stickyText[lang]
    expect(t.mark(t.page(2), 2)).toBe(page)
    expect(t.mark(t.noPage, 1)).toBe(none)
  },
)
test('F48-AC5 Given a saved note, when editing, then only changed fields are sent and the memo limit counts code points', () => {
  for (const [memo, color, data] of [
    ['memo', 'red', {}],
    ['', 'red', { note: '' }],
    ['memo', 'green', { color: 'green' }],
    ['new', 'navy', { note: 'new', color: 'navy' }],
  ] as const)
    expect(editBody(base, memo, color)).toEqual({ success: true, data })
  expect(editBody(base, '🌱'.repeat(1000), 'red').success).toBe(true)
  expect(editBody(base, '🌱'.repeat(1001), 'red')).toEqual({
    success: false,
    field: 'note',
  })
})
test('F48-AC7 Given a list response, when reading it, then only deck notes with valid page and color are accepted', () => {
  const row = { ...base, kind: 'deck' }
  expect(readViewerNotes({ notes: [row] })).toEqual([row])
  for (const invalid of [{ page: 0 }, { kind: 'external' }, { color: 'blue' }])
    expect(() => readViewerNotes({ notes: [{ ...row, ...invalid }] })).toThrow()
})

test('F48-AC14 Given external notes, when read for the viewer, then they share a pageless mark and only the external response shape is accepted', () => {
  const { page, ...fields } = base
  const row = { ...fields, kind: 'external' }
  const notes = readViewerNotes({ notes: [row] }, true)
  expect(notes).toEqual([{ ...row, page: null }])
  expect(pageMarks(notes)).toEqual([{ page: null, count: 1, dots: notes }])
  expect(() => readViewerNotes({ notes: [{ ...row, page }] }, true)).toThrow()
  expect(() =>
    readViewerNotes({ notes: [{ ...base, kind: 'deck' }] }, true),
  ).toThrow()
})
