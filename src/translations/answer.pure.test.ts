import { expect, test } from 'vitest'
import { parseTranslationAnswer } from './answer'

const expected = { count: 2, target: 'en' } as const

test('Given an answer with as many texts as were asked, When parsed, Then they are the translation, in order', () => {
  const texts = ['  First ', 'Second']
  expect(
    parseTranslationAnswer(
      JSON.stringify({ source: 'ja', texts, extra: true }),
      expected,
    ),
  ).toEqual({ kind: 'translated', texts })
})

test('F50-AC5: Given an answer whose source is the target language, When parsed, Then the page is untranslatable', () => {
  expect(
    parseTranslationAnswer('{"source":"en","texts":[]}', expected),
  ).toEqual({ kind: 'untranslatable' })
})

test('F50-AC5: Given an answer whose source is the target language and that still holds texts, When parsed, Then the page is untranslatable', () => {
  expect(
    parseTranslationAnswer('{"source":"en","texts":[" "]}', expected),
  ).toEqual({ kind: 'untranslatable' })
})

test('F50-AC6: Given an answer whose source is other, When parsed, Then the page is untranslatable', () => {
  expect(
    parseTranslationAnswer('{"source":"other","texts":[]}', expected),
  ).toEqual({ kind: 'untranslatable' })
})

test('F50-AC18: Given an answer with fewer texts than were asked, When parsed, Then it failed for the count', () => {
  expect(
    parseTranslationAnswer('{"source":"ja","texts":[""]}', expected),
  ).toEqual({ kind: 'failed', reason: 'wrong-count' })
})

test('F50-AC18: Given an answer with more texts than were asked, When parsed, Then it failed for the count', () => {
  expect(
    parseTranslationAnswer('{"source":"ja","texts":["a","b","c"]}', expected),
  ).toEqual({ kind: 'failed', reason: 'wrong-count' })
})

test.each(['', 'Sorry, I cannot.', '{"source":', '[]', '{invalid}'])(
  'F50-AC18: Given text that is not JSON, When parsed, Then it failed as not JSON',
  (raw) => {
    expect(parseTranslationAnswer(raw, expected)).toEqual({
      kind: 'failed',
      reason: 'not-json',
    })
  },
)

test.each([
  '{"source":"ja","texts":"x"}',
  '{"source":"ja","texts":[1]}',
  '{"source":"fr","texts":["x"]}',
  '{"texts":["x"]}',
])(
  'F50-AC18: Given JSON of another shape, When parsed, Then it failed for the shape',
  (raw) => {
    expect(parseTranslationAnswer(raw, expected)).toEqual({
      kind: 'failed',
      reason: 'wrong-shape',
    })
  },
)

test.each(['', '  '])(
  'F50-AC18: Given a translation with an empty text, When parsed, Then it failed for the shape',
  (text) => {
    expect(
      parseTranslationAnswer(
        JSON.stringify({ source: 'ja', texts: ['First', text] }),
        expected,
      ),
    ).toEqual({ kind: 'failed', reason: 'wrong-shape' })
  },
)

test('Given the JSON inside a code fence with a sentence before and after, When parsed, Then it is read', () => {
  const raw =
    'Here it is.\n```json\n{"source":"en","texts":["こんにちは"]}\n```\nAll done.'
  expect(parseTranslationAnswer(raw, { count: 1, target: 'ja' })).toEqual({
    kind: 'translated',
    texts: ['こんにちは'],
  })
})

test('F50-AC24: Given a translation that holds tags and entities, When parsed, Then the texts come back unchanged', () => {
  const texts = ['<b>Hello</b> &amp; <script>alert(1)</script>']
  expect(
    parseTranslationAnswer(JSON.stringify({ source: 'ja', texts }), {
      count: 1,
      target: 'en',
    }),
  ).toEqual({ kind: 'translated', texts })
})

test('Given a translation that holds curly braces, When parsed, Then the answer is cut at the outermost braces and the texts come back unchanged', () => {
  const texts = ['if (x) { y }', '{}']
  const raw = `Here it is:\n${JSON.stringify({ source: 'ja', texts })}\nAll done.`
  expect(parseTranslationAnswer(raw, { count: 2, target: 'en' })).toEqual({
    kind: 'translated',
    texts,
  })
})
