import { expect, test } from 'vitest'
import { MAX_PAGE } from './path'
import {
  askableSentences,
  pageAndTotal,
  pagesToPrefetch,
  textAnswer,
  translatedId,
} from './viewer-translation-prefetch'

test.each([
  [1, 30, [2, 3]],
  [10, 30, [11, 12]],
  [29, 30, [30]],
  [30, 30, []],
  [28, 30, [29, 30]],
  [1, 1, []],
])(
  'F50-AC60: Given page %i of %i, When the pages ahead are chosen, Then the next two at most come, nearest first, none past the end (%j)',
  (page, total, expected) => {
    expect(pagesToPrefetch(page, total)).toEqual(expected)
  },
)

test('F50-AC65: Given slides that tell no total, When the pages ahead are chosen, Then there are none', () => {
  expect(pagesToPrefetch(3, null)).toEqual([])
})

test.each([
  [1, 5, 0, []],
  [1, 5, 1, [2]],
  [1, 5, 4, [2, 3, 4, 5]],
  [5, 5, 2, []],
])(
  'Given a depth, When the pages ahead are chosen, Then the depth bounds them %#',
  (page, total, depth, expected) => {
    expect(pagesToPrefetch(page, total, depth)).toEqual(expected)
  },
)

test.each([
  [
    { type: 'slide:page', page: 3, total: 9 },
    { page: 3, total: 9 },
  ],
  [
    { type: 'slide:page', page: 3 },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 3, total: 2 },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 3, total: 1.5 },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 3, total: '9' },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 1, total: MAX_PAGE },
    { page: 1, total: MAX_PAGE },
  ],
  [
    { type: 'slide:page', page: 1, total: MAX_PAGE + 1 },
    { page: 1, total: null },
  ],
])(
  'Given a slide:page message %j, When read, Then page and total come back, and a total that cannot be one is null',
  (data, expected) => {
    expect(pageAndTotal(data)).toEqual(expected)
  },
)

test.each([
  [
    { type: 'slide:page', page: 3, readable: 5 },
    { page: 3, total: 5 },
  ],
  [
    { type: 'slide:page', page: 3, total: 9, readable: 5 },
    { page: 3, total: 9 },
  ],
  [
    { type: 'slide:page', page: 3, readable: 2 },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 3, readable: '5' },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 3, readable: 1.5 },
    { page: 3, total: null },
  ],
  [
    { type: 'slide:page', page: 3, total: 2, readable: 5 },
    { page: 3, total: 5 },
  ],
  [
    { type: 'slide:page', page: 1, readable: MAX_PAGE + 1 },
    { page: 1, total: null },
  ],
])(
  'F50-AC71: Given a slide:page message %j, When read, Then the count of pages readable ahead stands in for a missing total only (%j)',
  (data, expected) => {
    expect(pageAndTotal(data)).toEqual(expected)
  },
)

test.each([
  null,
  'slide:page',
  { type: 'slide:text', page: 3 },
  { type: 'slide:page', page: 0 },
  { type: 'slide:page', page: -1 },
  { type: 'slide:page', page: 1.5 },
  { type: 'slide:page', page: '3' },
  { type: 'slide:page', page: MAX_PAGE + 1 },
])('Given %j, When read as a page message, Then it tells nothing', (data) => {
  expect(pageAndTotal(data)).toBeNull()
})

const caps = { maxSentences: 3, maxSentenceChars: 20, maxTotalChars: 40 }

test.each([
  [['こんにちは'], 'en', true],
  [['  こんにちは  ', '世界'], 'en', true],
  [['Hello'], 'en', false],
  [['Hello'], 'ja', true],
  [['こんにちは'], 'ja', false],
  [['2026', '→'], 'en', false],
  [[], 'en', false],
  [[' ', 'こんにちは'], 'en', false],
  [['あ', 'い', 'う', 'え'], 'en', false],
  [['あ'.repeat(21)], 'en', false],
  [['あ'.repeat(20), 'い'.repeat(20), 'う'], 'en', false],
] as const)(
  'F50-AC60: Given the sentences %j for a reader in %s, When checked, Then they are worth sending: %s',
  (texts, target, worth) => {
    expect(askableSentences(texts, { caps, target })).toEqual(
      worth ? texts : null,
    )
  },
)

test('Given a slide:text answer, When read, Then the id, the page and the sentences come back as given', () => {
  expect(
    textAnswer({ type: 'slide:text', id: 'a-1', page: 4, texts: ['一', '二'] }),
  ).toEqual({ id: 'a-1', page: 4, texts: ['一', '二'] })
})

test.each([
  null,
  { type: 'slide:page', id: 'a', page: 4, texts: [] },
  { type: 'slide:text', page: 4, texts: [] },
  { type: 'slide:text', id: 1, page: 4, texts: [] },
  { type: 'slide:text', id: 'a', page: null, texts: [] },
  { type: 'slide:text', id: 'a', page: 4 },
  { type: 'slide:text', id: 'a', page: 4, texts: 'x' },
  { type: 'slide:text', id: 'a', page: 4, texts: ['x', 2] },
])('Given %j, When read as a text answer, Then it is none', (data) => {
  expect(textAnswer(data)).toBeNull()
})

test('Given the slides say a translation is on screen, When read, Then the id comes back; any other message tells none', () => {
  expect(translatedId({ type: 'slide:translated', id: 'a-1' })).toBe('a-1')
  expect(translatedId({ type: 'slide:translated' })).toBeNull()
  expect(translatedId({ type: 'slide:text', id: 'a-1' })).toBeNull()
  expect(translatedId(undefined)).toBeNull()
})
