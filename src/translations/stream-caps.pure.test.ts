import { expect, test } from 'vitest'
import { streamCapsFor } from './stream-caps'

const caps = { maxSentences: 201, maxSentenceChars: 2001, maxTotalChars: 10001 }

test('F50-AC19: Given one page, When selecting caps, Then all configured limits apply', () => {
  expect(streamCapsFor(caps, 1)).toEqual(caps)
})

test('F50-AC19: Given higher configured limits, When combining two pages, Then all stream limits apply', () => {
  expect(streamCapsFor(caps, 2)).toEqual({
    maxSentences: 200,
    maxSentenceChars: 2000,
    maxTotalChars: 10000,
  })
})

test('F50-AC19: Given mixed limits, When combining five pages, Then the lower limit applies per field', () => {
  expect(streamCapsFor({ ...caps, maxSentenceChars: 10 }, 5)).toEqual({
    maxSentences: 200,
    maxSentenceChars: 10,
    maxTotalChars: 10000,
  })
})
