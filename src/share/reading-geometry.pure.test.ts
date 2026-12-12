import { expect, test } from 'vitest'
import { MAX_PAGE } from './path'
import {
  probedTotal,
  readingPageCount,
  readingScale,
  readingTotal,
  readingDeckUrl,
  readingPageSources,
  readingPageTitle,
} from './reading-geometry'

test('F49-AC16: Given a reported count, When parsed, Then only canonical page counts are accepted', () => {
  for (const input of [
    undefined,
    '',
    '0',
    '03',
    '3.5',
    'abc',
    ' 3',
    String(MAX_PAGE + 1),
  ])
    expect(readingPageCount(input)).toBeNull()
  for (const n of [1, 3, MAX_PAGE]) expect(readingPageCount(String(n))).toBe(n)
})
test('F49-AC16: Given a deck or launch origin, When building sources, Then pages start at one and replace any fragment', () => {
  const base = 'https://deck.example/talk/'
  expect(readingDeckUrl({ src: base + '#2' })).toBe(base)
  expect(readingDeckUrl({ src: '', origin: 'https://deck.example' })).toBe(
    'https://deck.example/',
  )
  expect(readingPageSources(base + '#2', 2)).toEqual([base + '#1', base + '#2'])
  expect(readingPageSources(base, 0)).toEqual([])
})
test('F49-AC17: Given localized titles, When naming a frame, Then its title includes the page', () => {
  expect(readingPageTitle('Page {n}', 3)).toBe('Page 3')
  expect(readingPageTitle('{n} ページ目', 2)).toBe('2 ページ目')
})

test('F49-AC16: Given a desktop frame, When a box is measured, Then its width determines the scale', () => {
  for (const width of [1280, 358, 0.000001])
    expect(readingScale(width)).toBe(width / 1280)
  for (const width of [0, -1, NaN, Infinity, -Infinity])
    expect(readingScale(width)).toBeNull()
})
test('F49-AC16: Given available totals, When choosing a count, Then the reading frame takes precedence', () => {
  expect(readingTotal(2, 3)).toBe(3)
  expect(readingTotal(null, 1)).toBe(1)
  expect(readingTotal(MAX_PAGE, null)).toBe(MAX_PAGE)
  expect(readingTotal(null, null)).toBeNull()
})

test('F49-AC39: Given no reports or only the requested page, When probing, Then the total is unknown', () => {
  expect(probedTotal(MAX_PAGE, [])).toBeNull()
  expect(probedTotal(MAX_PAGE, [{ page: MAX_PAGE, total: null }])).toBeNull()
})

test.each([
  { pages: [MAX_PAGE, 5], expected: 5 },
  { pages: [MAX_PAGE, 4, 5], expected: 5 },
  { pages: [5, 4], expected: 5 },
  { pages: [1], expected: 1 },
  { pages: [MAX_PAGE - 1], expected: MAX_PAGE - 1 },
])(
  'F49-AC38: Given pages $pages without totals, When probing, Then the highest clamped page is $expected',
  ({ pages, expected }) => {
    expect(
      probedTotal(
        MAX_PAGE,
        pages.map((page) => ({ page, total: null })),
      ),
    ).toBe(expected)
  },
)

test('F49-AC38: Given intermediate pages, When suraido.js reports its total, Then the result is five', () => {
  expect(
    probedTotal(MAX_PAGE, [
      { page: MAX_PAGE, total: null },
      { page: 4, total: null },
      { page: MAX_PAGE, total: null },
      { page: 5, total: 5 },
    ]),
  ).toBe(5)
})

test('F49-AC38: Given multiple totals, When later pages arrive, Then the last valid total wins', () => {
  expect(
    probedTotal(MAX_PAGE, [
      { page: MAX_PAGE, total: MAX_PAGE },
      { page: 2, total: 6 },
      { page: 8, total: 3 },
    ]),
  ).toBe(6)
})

test.each([4, 0, -1, 5.5, MAX_PAGE + 1, NaN, Infinity])(
  'F49-AC39: Given invalid total %s, When the page clamps, Then its page determines the count',
  (total) => {
    expect(probedTotal(MAX_PAGE, [{ page: 5, total }])).toBe(5)
  },
)

test.each([0, -1, 1.5, NaN, Infinity])(
  'F49-AC39: Given invalid page %s, When it reports a count, Then the total is unknown',
  (page) => {
    expect(probedTotal(MAX_PAGE, [{ page, total: 8 }])).toBeNull()
  },
)

test('F49-AC39: Given a page beyond the request, When it reports no total, Then the total is unknown', () => {
  expect(probedTotal(5, [{ page: 6, total: null }])).toBeNull()
})

test.each([MAX_PAGE + 1, 0, -1, 2.5, NaN, Infinity])(
  'F49-AC39: Given invalid requested page %s, When a valid count arrives, Then the total is unknown',
  (requested) => {
    expect(probedTotal(requested, [{ page: 1, total: 5 }])).toBeNull()
  },
)

test('F49-AC38: Given a probe count, When selecting the reading total, Then reported and viewer totals take precedence in order', () => {
  expect(readingTotal(6, 7, 5)).toBe(7)
  expect(readingTotal(6, null, 5)).toBe(6)
  expect(readingTotal(null, null, 5)).toBe(5)
})
