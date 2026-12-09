import { expect, test } from 'vitest'
import { stickyText } from './viewer-text'
import {
  noteOnPage,
  editBody,
  readViewerNotes,
  type ViewerNote,
} from './viewer-list'

const base = {
  id: 'a',
  page: 2,
  color: 'red',
  note: 'memo',
  createdAt: 10,
} satisfies ViewerNote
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
test('F48-AC63 Given a list response, when reading it, then only deck notes with valid page and color are accepted', () => {
  const row = { ...base, kind: 'deck' }
  expect(readViewerNotes({ notes: [row] })).toEqual([row])
  for (const invalid of [{ page: 0 }, { kind: 'external' }, { color: 'blue' }])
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

test('F48-AC4: Given notes on known and unknown pages, when opening a page, then only its own note is selected', () => {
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
