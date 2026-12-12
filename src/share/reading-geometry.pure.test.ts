import { expect, test } from 'vitest'
import { MAX_PAGE } from './path'
import {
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
