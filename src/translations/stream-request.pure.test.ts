import { expect, test } from 'vitest'
import { parseStreamRequest } from './stream-request'

const caps = { maxSentences: 3, maxSentenceChars: 4, maxTotalChars: 7 }
const large = {
  maxSentences: 201,
  maxSentenceChars: 2001,
  maxTotalChars: 10001,
}

function body(...groups: string[][]) {
  return {
    target: 'ja',
    pages: groups.map((texts, index) => ({ page: index + 1, texts })),
  }
}

test('F50-AC19: Given one page at the largest safe number, When parsed, Then its sentences are normalized in order', () => {
  const page = Number.MAX_SAFE_INTEGER
  const pages = [{ page, texts: [' e\u0301 ', ' a\t  b '] }]
  expect(parseStreamRequest({ target: 'en', pages }, large)).toEqual({
    kind: 'ok',
    target: 'en',
    pages: [{ page, sentences: ['é', 'a b'] }],
  })
})

test('F50-AC19: Given five unordered pages, When parsed, Then normalized pages keep request order', () => {
  const numbers = [3, 2, 4, 1, 5]
  const pages = numbers.map((page) => ({ page, texts: [' p  ' + page] }))
  expect(parseStreamRequest({ target: 'ja', pages }, large)).toEqual({
    kind: 'ok',
    target: 'ja',
    pages: numbers.map((page) => ({ page, sentences: ['p ' + page] })),
  })
})

test.each([
  { given: 'null', input: null },
  { given: 'an array', input: [] },
  { given: 'an unsupported target', input: { ...body(['a']), target: 'fr' } },
  { given: 'missing pages', input: { target: 'ja' } },
  { given: 'empty pages', input: body() },
  { given: 'non-array pages', input: { target: 'en', pages: {} } },
  {
    given: 'nonadjacent duplicate numbers',
    input: {
      target: 'ja',
      pages: [1, 2, 1].map((page) => ({ page, texts: ['a'] })),
    },
  },
])('F50-AC19: Given $given, When parsed, Then it is malformed', ({ input }) => {
  expect(parseStreamRequest(input, caps)).toEqual({ kind: 'malformed' })
})

test.each([0, -1, 1.5, '1', 2 ** 53])(
  'F50-AC19: Given page number %j, When parsed, Then it is malformed',
  (page) => {
    const pages = [{ page, texts: ['a'] }]
    expect(parseStreamRequest({ target: 'ja', pages }, caps).kind).toBe(
      'malformed',
    )
  },
)

test.each(['text', [1], [], [' ']].map((texts) => ({ texts })))(
  'F50-AC19: Given invalid texts $texts, When parsed, Then it is malformed',
  ({ texts }) => {
    const pages = [{ page: 1, texts }]
    expect(parseStreamRequest({ target: 'en', pages }, caps).kind).toBe(
      'malformed',
    )
  },
)

test('F50-AC19: Given six small pages, When parsed, Then the request is too large', () => {
  const input = body(['a'], ['b'], ['c'], ['d'], ['e'], ['f'])
  expect(parseStreamRequest(input, large)).toEqual({ kind: 'too-large' })
})

test.each([
  ['three sentences', 'ok', body(['a', 'b'], ['c'])],
  ['four sentences', 'too-large', body(['a', 'b'], ['c', 'd'])],
  ['four emoji', 'ok', body(['a'], ['😀'.repeat(4)])],
  ['five emoji', 'too-large', body(['a'], ['😀'.repeat(5)])],
  ['seven code points', 'ok', body(['abcd'], ['😀😀😀'])],
  ['eight code points', 'too-large', body(['abcd'], ['😀😀😀😀'])],
  ['excess raw spaces', 'too-large', body(['a'], ['b    '])],
  ['NFC expanding one sentence', 'too-large', body(['שּׁשּׁ'], ['a'])],
  ['NFC expanding the total', 'too-large', body(['שּׁa'], ['abcd'])],
  ['excess raw text and a blank', 'too-large', body(['abcde'], [' '])],
  ['NFC overflow and a blank', 'malformed', body(['שּׁשּׁ'], [' '])],
])(
  'F50-AC19: Given %s, When parsed, Then the result is %s',
  (_, kind, input) => {
    expect(parseStreamRequest(input, caps).kind).toBe(kind)
  },
)

test('F50-AC19: Given six pages with a duplicate and excess text, When parsed, Then the shape error wins', () => {
  const pages = [1, 2, 3, 4, 5, 1].map((page) => ({ page, texts: ['abcde'] }))
  expect(parseStreamRequest({ target: 'ja', pages }, caps)).toEqual({
    kind: 'malformed',
  })
})

test('F50-AC19: Given a long sentence at the configured limit, When parsed, Then only a single page may carry it', () => {
  const long = ['a'.repeat(2001)]
  expect(parseStreamRequest(body(long), large).kind).toBe('ok')
  expect(parseStreamRequest(body(long, ['b']), large).kind).toBe('too-large')
  expect(parseStreamRequest(body(['a'.repeat(2002)]), large).kind).toBe(
    'too-large',
  )
})

test('F50-AC288: Given a request that names the version of the slides, one that does not, and one that names none there can be, When it is read, Then the version is told, or absent, or the request refused', () => {
  const version = '8476c257-859d-42f4-a2ba-b7f874dc746b'
  const input = body(['a'])
  const read = (value: unknown) => parseStreamRequest(value, caps)
  expect(read({ ...input, version })).toMatchObject({ kind: 'ok', version })
  expect(read(input)).toMatchObject({ kind: 'ok', version: undefined })
  expect(read({ ...input, version: 'wrong' })).toEqual({ kind: 'malformed' })
})
