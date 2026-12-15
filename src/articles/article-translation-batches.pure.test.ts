import { expect, test } from 'vitest'
import { withinCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { articleTranslationBatches } from './article-translation-batches'

const caps = { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 }

function batches(texts: string[], limits = caps) {
  return articleTranslationBatches(texts, limits).map((batch) =>
    batch.map((piece) => piece.text),
  )
}

test('F50-AC110: Given adjacent nodes, When a batch reaches 1000 code points, Then the next node starts another batch', () => {
  const first = '星'.repeat(999)
  expect(batches([first, '月', '空'])).toEqual([[first, '月'], ['空']])
})

test('F50-AC110: Given 1001 code points in one node, When splitting at 1000, Then a surrogate pair stays intact and offsets select the originals', () => {
  const first = '星'.repeat(999) + '😀'
  expect(batches([first])).toEqual([[first]])
  expect(articleTranslationBatches([first + '月'], caps)).toEqual([
    [{ node: 0, start: 0, end: 1001, text: first }],
    [{ node: 0, start: 1001, end: 1002, text: '月' }],
  ])
})

test('F50-AC110: Given 41 short nodes, When packing them, Then only the first 40 share a batch', () => {
  const full = Array.from({ length: 40 }, (_, i) => '星' + i)
  expect(batches([...full, '月'])).toEqual([full, ['月']])
})

test('F50-AC110: Given punctuation and whitespace, When splitting a long node, Then each piece maps back to its source without consuming separators', () => {
  const texts = ['星。光る  月 空の色', '', '朝']
  const pieces = articleTranslationBatches(texts, {
    ...caps,
    maxSentenceChars: 4,
  }).flat()
  expect(pieces.map((piece) => piece.text)).toEqual([
    '星。',
    '光る',
    '月',
    '空の色',
    '朝',
  ])
  const restored = [...texts]
  for (const { node, start, end, text } of pieces.reverse()) {
    expect(texts[node].slice(start, end)).toBe(text)
    const value = restored[node]
    restored[node] = value.slice(0, start) + '[' + text + ']' + value.slice(end)
  }
  expect(restored).toEqual(['[星。][光る]  [月] [空の色]', '', '[朝]'])
})

test('F50-AC110: Given many pieces of one node, When packing across batches, Then all code points remain in order', () => {
  const text = '😀星月'.repeat(1000) + '空'
  const result = batches([text])
  expect(result).toHaveLength(4)
  expect(result.flat().join('')).toBe(text)
  expect(result.flat().every((part) => Array.from(part).length <= 1000)).toBe(
    true,
  )
})

test.each([
  ['maxSentences', 1, ['星', '月'], [['星'], ['月']]],
  ['maxSentenceChars', 3, ['星  月'], [['星', '月']]],
  ['maxTotalChars', 3, ['星  月'], [['星', '月']]],
  ['maxSentenceChars', 2, ['星\u0344月'], [['月']]],
  ['maxTotalChars', 2, ['星\u0344月'], [['月']]],
  ['maxSentenceChars', 3, ['月星\u0344'], [['月', '星\u0344']]],
  ['maxTotalChars', 3, ['月', '星\u0344'], [['月'], ['星\u0344']]],
  ['maxTotalChars', 4, ['月', '星  空'], [['月'], ['星  空']]],
  ['maxSentences', 0, ['星'], []],
] as const)(
  'F50-AC110 F50-AC114: Given %s of %i and %j, When packing, Then raw and normalized batches fit',
  (key, limit, texts, expected) => {
    const limits = { ...caps, [key]: limit }
    const result = batches([...texts], limits)
    expect(result).toEqual(expected)
    for (const batch of result) {
      expect(withinCaps(batch, limits)).toBe(true)
      expect(withinCaps(batch.map(normalizeSentence), limits)).toBe(true)
    }
  },
)

test('F50-AC114: Given empty nodes and whitespace, When packing, Then there is nothing to request', () => {
  expect(batches([])).toEqual([])
  expect(batches(['', ' \n　'])).toEqual([])
})

test('F50-AC114: Given a code point that cannot fit after normalization, When packing, Then it stays in place and later text remains eligible', () => {
  expect(
    articleTranslationBatches(['\u0344星'], { ...caps, maxSentenceChars: 1 }),
  ).toEqual([[{ node: 0, start: 1, end: 2, text: '星' }]])
})
