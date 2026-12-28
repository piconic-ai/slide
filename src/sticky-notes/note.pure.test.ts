import { expect, test } from 'vitest'
import {
  createStickyNoteSchema,
  toStickyNoteView,
  updateStickyNoteSchema,
} from './note'
import { noteCount, noteLength, STICKY_COLORS } from './note-rules'

test.each([null, 1, 9999])(
  'Given page %s alone, when parsed, then the note is empty and yellow',
  (page) => {
    expect(createStickyNoteSchema.parse({ page })).toEqual({
      page,
      note: '',
      color: 'yellow',
    })
  },
)

test.each(STICKY_COLORS)(
  'Given color %s, when parsed, then whitespace and color are preserved',
  (color) => {
    const input = { note: '  hello\n', color, page: 2 }
    expect(createStickyNoteSchema.parse(input)).toEqual(input)
    expect(updateStickyNoteSchema.parse({ color })).toEqual({ color })
  },
)

test.each([0, 10000, 1.5, -1, '3', NaN, undefined])(
  'Given page %s, when creating, then validation fails',
  (page) =>
    expect(createStickyNoteSchema.safeParse({ page }).success).toBe(false),
)

test.each([{ color: 'pink' }, { note: 123 }, { note: '', extra: true }])(
  'Given invalid fields %o, when creating or updating, then validation fails',
  (fields) => {
    expect(
      createStickyNoteSchema.safeParse({ ...fields, page: null }).success,
    ).toBe(false)
    expect(updateStickyNoteSchema.safeParse(fields).success).toBe(false)
  },
)

test.each([0, 300, 301])(
  'Given %i emoji, when creating or updating, then the limit counts code points',
  (length) => {
    const note = '😀'.repeat(length)
    expect(createStickyNoteSchema.safeParse({ page: null, note }).success).toBe(
      length <= 300,
    )
    expect(updateStickyNoteSchema.safeParse({ note }).success).toBe(
      length <= 300,
    )
  },
)

test.each([{ marked: true }, { marked: false }, { marked: true, note: 'x' }])(
  'F48-AC161: Given patch %o, when updating, then the marker is changed with or without the memo',
  (patch) => expect(updateStickyNoteSchema.parse(patch)).toEqual(patch),
)

test.each([
  {},
  { note: undefined },
  { marked: undefined },
  { marked: 'true' },
  { note: '', page: null },
])(
  'Given patch %o, when updating, then empty or immutable fields are rejected',
  (patch) =>
    expect(updateStickyNoteSchema.safeParse(patch).success).toBe(false),
)

test.each([null, 9])(
  'Given an external row marked at %s, when projected, then its view omits the page and says whether it is marked',
  (marked_at) => {
    const row = {
      id: 'external',
      target_kind: 'external',
      page: null,
      note: 'memo',
      color: 'green',
      marked_at,
      created_at: 2,
      updated_at: 3,
    } as const
    expect(toStickyNoteView(row)).toStrictEqual({
      id: 'external',
      kind: 'external',
      note: 'memo',
      color: 'green',
      marked: marked_at !== null,
      createdAt: 2,
      updatedAt: 3,
    })
  },
)

test.each([
  [0, '', false],
  [270, '', false],
  [271, '271/300', false],
  [299, '299/300', false],
  [300, '300/300', true],
  [305, '305/300', true],
])(
  'Given a memo of %i characters, when counting, then it shows %j and is full %s',
  (length, text, full) => {
    expect(noteCount(length)).toEqual({ text, full })
  },
)

test('Given emoji and combined characters, when measuring, then each code point counts once', () => {
  expect(noteLength('😀a')).toBe(2)
  expect(noteLength('')).toBe(0)
})
