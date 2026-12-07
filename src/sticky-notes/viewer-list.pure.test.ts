import { expect, test } from 'vitest'
import {
  editBody,
  pageMarks,
  readDeckNotes,
  targetPage,
  markLabel,
  type DeckNote,
} from './viewer-list'
const base = {
  id: 'a',
  page: 2,
  color: 'red',
  note: 'memo',
  createdAt: 10,
} satisfies DeckNote
test('F48-AC6/AC13 Given unsorted notes including a page-less note, when building marks, then page and creation order apply and the page-less jump opens page one', () => {
  const none = { ...base, id: 'none', page: null }
  expect(
    pageMarks([
      { ...base, id: 'later', createdAt: 11 },
      none,
      base,
      { ...base, id: 'first', page: 1 },
    ]).map((n) => n.id),
  ).toEqual(['first', 'a', 'later'])
  expect(targetPage(none)).toBe(1)
  expect(targetPage(base)).toBe(2)
})
test.each([
  ['ja', '2 ページの付箋(赤)'],
  ['en', 'Sticky note on page 2 (Red)'],
] as const)(
  'F48-AC6/AC24 Given %s and a long memo, when naming a mark, then the excerpt contains whole code points',
  (lang, prefix) => {
    expect(markLabel({ ...base, note: '🌱'.repeat(33) }, lang)).toBe(
      prefix + ': ' + '🌱'.repeat(32) + '…',
    )
    expect(markLabel({ ...base, note: '' }, lang)).toBe(prefix)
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
  expect(readDeckNotes({ notes: [row] })).toEqual([row])
  for (const invalid of [{ page: 0 }, { kind: 'external' }, { color: 'blue' }])
    expect(() => readDeckNotes({ notes: [{ ...row, ...invalid }] })).toThrow()
})
