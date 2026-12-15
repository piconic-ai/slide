import { expect, test } from 'vitest'
import { parseReadingTranslationPosition } from './viewer-translation-events'

const position = {
  count: 10,
  scrollTop: -12.5,
  viewportHeight: 600,
  stride: 188.25,
  range: { first: 1, last: 7 },
}

test.each([position, { ...position, count: 1, range: { first: 1, last: 1 } }])(
  'F50-AC83: Given $count pages and space above the first box, When the position arrives, Then the offset and range are preserved',
  (detail) => expect(parseReadingTranslationPosition(detail)).toEqual(detail),
)

test('F50-AC83: Given extra position and range keys, When parsed, Then only the required keys remain', () => {
  const detail = {
    ...position,
    extra: 1,
    range: { ...position.range, extra: 2 },
  }
  expect(parseReadingTranslationPosition(detail)).toStrictEqual(position)
})

test('F50-AC83: Given an array with position fields, When parsed, Then no position is accepted', () => {
  const detail = Object.assign([], position)
  expect(parseReadingTranslationPosition(detail)).toBeNull()
})

test.each([
  null,
  false,
  1,
  'position',
  {},
  { ...position, count: 0 },
  { ...position, count: Number.MAX_SAFE_INTEGER + 1 },
  { ...position, count: 10.5 },
  { ...position, count: Infinity },
  { ...position, scrollTop: NaN },
  { ...position, scrollTop: -Infinity },
  { ...position, scrollTop: '12' },
  { ...position, viewportHeight: 0 },
  { ...position, viewportHeight: 0.5 },
  { ...position, viewportHeight: Infinity },
  { ...position, stride: -1 },
  { ...position, stride: 0 },
  { ...position, stride: NaN },
  { ...position, range: null },
  { ...position, range: Object.assign([], position.range) },
  { ...position, range: { first: 0, last: 1 } },
  { ...position, range: { first: 2, last: 1 } },
  { ...position, range: { first: 1, last: 11 } },
  { ...position, range: { first: 1.5, last: 2 } },
  { ...position, range: { first: 1, last: 2.5 } },
])(
  'F50-AC83: Given invalid position %j, When parsed, Then no position is accepted',
  (detail) => expect(parseReadingTranslationPosition(detail)).toBeNull(),
)
