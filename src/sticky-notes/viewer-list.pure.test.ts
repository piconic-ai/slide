import { expect, test } from 'vitest'
import { stickyText } from './viewer-text'
import {
  noteOnPage,
  editBody,
  pageMarks,
  readViewerNotes,
  targetPage,
  type ViewerNote,
} from './viewer-list'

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
  const fourth = {
    ...base,
    id: 'fourth',
    color: 'green' as const,
    createdAt: 13,
  }
  expect(pageMarks([fourth, first, third, later, none, base], 'ja')).toEqual([
    { page: 1, count: 1, label: '1 ページの付箋 1 枚(赤)', dots: [first] },
    {
      page: 2,
      count: 4,
      label: '2 ページの付箋 4 枚(赤、赤、赤、緑)',
      dots: [base, later, third],
    },
  ])
  expect(targetPage(none)).toBe(1)
  expect(targetPage(base)).toBe(2)
})
test.each([
  ['ja', '2 ページの付箋 1 枚(赤)', '2 ページの付箋 2 枚(赤、緑)'],
  ['en', 'Page 2, 1 sticky note (Red)', 'Page 2, 2 sticky notes (Red, Green)'],
] as const)(
  'F48-AC6/AC24 Given %s, when naming a mark, then it includes page, count and colors',
  (lang, single, multiple) => {
    expect(pageMarks([base], lang)[0].label).toBe(single)
    expect(
      pageMarks([base, { ...base, id: 'b', color: 'green' }], lang)[0].label,
    ).toBe(multiple)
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
  expect(editBody(base, '🌱'.repeat(300), 'red').success).toBe(true)
  expect(editBody(base, '🌱'.repeat(301), 'red')).toEqual({
    success: false,
    field: 'note',
  })
})
test('F48-AC61 Given a memo longer than the limit, when only its color is edited, then the memo is not refused', () => {
  const legacy = { ...base, note: '🌱'.repeat(400) }
  expect(editBody(legacy, legacy.note, 'green')).toEqual({
    success: true,
    data: { color: 'green' },
  })
  expect(editBody(legacy, legacy.note + 'a', 'red')).toEqual({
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

test('F48-AC14 Given external notes, when read for the viewer, then they have no marks and only the external response shape is accepted', () => {
  const { page, ...fields } = base
  const row = { ...fields, kind: 'external' }
  const notes = readViewerNotes({ notes: [row] }, true)
  expect(notes).toEqual([{ ...row, page: null }])
  expect(pageMarks(notes, 'ja')).toEqual([])
  expect(() => readViewerNotes({ notes: [{ ...row, page }] }, true)).toThrow()
  expect(() =>
    readViewerNotes({ notes: [{ ...base, kind: 'deck' }] }, true),
  ).toThrow()
})

test('Given notes on known and unknown pages, when opening a page, then only its own note is selected', () => {
  const unknown = { ...base, page: null }
  const notes = [base, unknown]
  expect(noteOnPage(notes, null)).toBe(unknown)
  expect(noteOnPage(notes, 2)).toBe(base)
  expect(noteOnPage(notes, 1)).toBeNull()
})

test.each([
  [
    'ja',
    '12 ページの付箋を開く',
    '3・4 ページの付箋を開く',
    '3・4・5 ページの付箋を開く',
  ],
  [
    'en',
    'Open the note on page 12',
    'Open the notes on pages 3, 4',
    'Open the notes on pages 3, 4, 5',
  ],
] as const)('names single and grouped tabs in %s', (lang, one, two, three) => {
  expect(stickyText[lang].tab(12)).toBe(one)
  expect(stickyText[lang].tabs([12])).toBe(one)
  expect(stickyText[lang].tabs([3, 4])).toBe(two)
  expect(stickyText[lang].tabs([3, 4, 5])).toBe(three)
})
