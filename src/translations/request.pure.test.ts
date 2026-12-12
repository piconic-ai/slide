import { expect, test } from 'vitest'
import { parseTranslationRequest } from './request'

const caps = { maxSentences: 3, maxSentenceChars: 10, maxTotalChars: 20 }

test('Given a body with a target and sentences, When parsed, Then it is ok, with the sentences normalized in order', () => {
  expect(
    parseTranslationRequest(
      { target: 'en', texts: [' 一  二 ', ' 本文 '] },
      caps,
    ),
  ).toEqual({
    kind: 'ok',
    target: 'en',
    sentences: ['一 二', '本文'],
  })
})

test.each([
  null,
  'text',
  {},
  { target: 'ja', texts: 'text' },
  { target: 'ja', texts: ['text', 1] },
  { target: 'fr', texts: ['text'] },
  { texts: ['text'] },
])(
  'Given a body of another shape, When parsed, Then it is malformed',
  (body) => {
    expect(parseTranslationRequest(body, caps)).toEqual({ kind: 'malformed' })
  },
)

test('Given no sentences, When parsed, Then it is malformed', () => {
  expect(parseTranslationRequest({ target: 'en', texts: [] }, caps)).toEqual({
    kind: 'malformed',
  })
})

test('Given a sentence of white space only, When parsed, Then it is malformed', () => {
  expect(
    parseTranslationRequest({ target: 'en', texts: ['text', '  '] }, caps),
  ).toEqual({ kind: 'malformed' })
})

test('F50-AC19: Given sentences exactly at every cap, When parsed, Then it is ok', () => {
  const texts = ['a'.repeat(10), 'b'.repeat(9), 'c']
  expect(parseTranslationRequest({ target: 'ja', texts }, caps)).toEqual({
    kind: 'ok',
    target: 'ja',
    sentences: texts,
  })
})

test.each([
  { given: 'one sentence more than the cap', texts: ['a', 'b', 'c', 'd'] },
  { given: 'a sentence one character over its cap', texts: ['a'.repeat(11)] },
  {
    given: 'sentences one character over the total',
    texts: ['a'.repeat(10), 'b'.repeat(10), 'c'],
  },
  {
    given: 'a sentence that only white space makes too long',
    texts: ['abcde' + ' '.repeat(10)],
  },
])('F50-AC19: Given $given, When parsed, Then it is too large', ({ texts }) => {
  expect(parseTranslationRequest({ target: 'en', texts }, caps)).toEqual({
    kind: 'too-large',
  })
})

test('Given a body with a key nobody asked for, When parsed, Then it is ok and the key is ignored', () => {
  expect(
    parseTranslationRequest(
      { target: 'ja', texts: ['text'], extra: true },
      caps,
    ),
  ).toEqual({
    kind: 'ok',
    target: 'ja',
    sentences: ['text'],
  })
})

test('F50-AC19: Given too many sentences and a sentence of white space only, When parsed, Then it is too large, not malformed', () => {
  expect(
    parseTranslationRequest(
      { target: 'en', texts: ['a', 'b', 'c', '  '] },
      caps,
    ),
  ).toEqual({ kind: 'too-large' })
})

test('F50-AC19: Given a sentence that normalizing makes longer than its cap, When parsed, Then it is too large', () => {
  // U+FB2C (a Hebrew letter with two points) becomes three code points in NFC.
  expect(
    parseTranslationRequest({ target: 'en', texts: ['שּׁ'.repeat(4)] }, caps),
  ).toEqual({ kind: 'too-large' })
})
