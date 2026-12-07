import { expect, test } from 'vitest'
import { COMMUNITY_COLORS } from '../site/cover-pattern'
import {
  createStickyNoteSchema,
  toStickyNoteView,
  updateStickyNoteSchema,
} from './note'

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

test.each(COMMUNITY_COLORS)(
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

test.each([0, 1000, 1001])(
  'Given %i emoji, when creating or updating, then the limit counts code points',
  (length) => {
    const note = '😀'.repeat(length)
    expect(createStickyNoteSchema.safeParse({ page: null, note }).success).toBe(
      length <= 1000,
    )
    expect(updateStickyNoteSchema.safeParse({ note }).success).toBe(
      length <= 1000,
    )
  },
)

test.each([{}, { note: undefined }, { note: '', page: null }])(
  'Given patch %o, when updating, then empty or immutable fields are rejected',
  (patch) =>
    expect(updateStickyNoteSchema.safeParse(patch).success).toBe(false),
)

test('Given an external row, when projected, then its view omits the page', () => {
  const row = {
    id: 'external',
    target_kind: 'external',
    page: null,
    note: 'memo',
    color: 'green',
    created_at: 2,
    updated_at: 3,
  } as const
  expect(toStickyNoteView(row)).toStrictEqual({
    id: 'external',
    kind: 'external',
    note: 'memo',
    color: 'green',
    createdAt: 2,
    updatedAt: 3,
  })
})
