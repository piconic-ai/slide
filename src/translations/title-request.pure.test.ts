import { expect, test } from 'vitest'
import {
  matchedTitleSentences,
  parseTitleRequest,
  titleResponse,
} from './title-request'

const caps = { maxSentences: 3, maxSentenceChars: 3, maxTotalChars: 6 }
const item = { handle: 'alice', slug: 'intro', title: '入門' }
const body = { target: 'en', items: [item] }

test.each([
  null,
  { ...body, target: 'fr' },
  { ...body, items: [] },
  { ...body, items: [null] },
  { ...body, items: [{ handle: 'alice', slug: 'intro' }] },
  { ...body, items: [{ ...item, slug: 1 }] },
  { ...body, items: [{ ...item, title: null }] },
  { ...body, items: [{ ...item, ownerUserId: 'bob' }] },
  { ...body, translationAllowed: true },
])(
  'F50-AC125: Given invalid input %j, When parsed, Then the batch is malformed',
  (input) => {
    expect(parseTitleRequest(input, caps)).toEqual({ kind: 'malformed' })
  },
)

test('F50-AC125: Given duplicates and invalid identifiers, When parsed, Then all positions survive for individual checks', () => {
  const items = [item, { handle: '', slug: '/', title: '' }, item]
  const input = { target: 'en', items }
  expect(parseTitleRequest(input, caps)).toEqual({ kind: 'ok', ...input })
})

test('F50-AC125: Given emoji and combining marks at the caps, When parsed, Then the original titles survive', () => {
  const items = ['😀😀😀', 'e\u0301', 'a'].map((title) => ({ ...item, title }))
  const input = { target: 'ja', items }
  expect(parseTitleRequest(input, caps)).toEqual({ kind: 'ok', ...input })
})

test.each([
  { given: 'too many titles', titles: ['a', 'a', 'a', 'a'] },
  { given: 'a long raw title', titles: ['e\u0301😀😀'] },
  { given: 'a large raw total', titles: ['  a', 'bbb', 'c'] },
  { given: 'a long NFC title', titles: ['\uFB2Cx'] },
  { given: 'a large NFC total', titles: ['\uFB2C', 'bbb', 'c'] },
])(
  'F50-AC125: Given $given, When parsed, Then the entire batch exceeds the caps',
  ({ titles }) => {
    const items = titles.map((title) => ({ ...item, title }))
    expect(parseTitleRequest({ ...body, items }, caps)).toEqual({
      kind: 'too-large',
    })
  },
)

test.each([
  [null, 'intro'],
  ['新', '旧'],
  ['é', 'e\u0301'],
  ['', ''],
  ['  ', '  '],
] as const)(
  'F50-AC128: Given current title %j, When checking %j, Then no text is sent',
  (current, displayed) => {
    expect(matchedTitleSentences(current, displayed, 'ja', caps)).toBeNull()
  },
)

test('F50-AC128: Given an exact match, When preparing the title, Then one normalized sentence is sent', () => {
  const title = 'e\u0301'
  expect(matchedTitleSentences(title, title, 'ja', caps)).toEqual(['é'])
})

const first = { kind: 'translated', texts: ['Introduction'] } as const
const last = { kind: 'translated', texts: ['Next'] } as const
const original = { translated: false }

test.each([
  null,
  { kind: 'untranslated', reason: 'limit' },
  { kind: 'translated', texts: [] },
  { kind: 'translated', texts: [' '] },
  { kind: 'translated', texts: ['A', 'B'] },
] as const)(
  'F50-AC126 F50-AC127: Given %j between successes, When responding, Then only its position falls back without a reason',
  (middle) => {
    const items = [item, item, { ...item, slug: 'next', title: '続き' }]
    expect(titleResponse(items, [first, middle, last])).toEqual({
      results: [
        { translated: true, texts: ['Introduction'] },
        original,
        { translated: true, texts: ['Next'] },
      ],
    })
  },
)

test.each([1, 3])(
  'F50-AC127: Given two items, When %i results arrive, Then both titles stay original',
  (count) => {
    expect(titleResponse([item, item], Array(count).fill(first))).toEqual({
      results: [original, original],
    })
  },
)
