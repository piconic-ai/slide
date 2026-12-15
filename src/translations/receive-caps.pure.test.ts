import { expect, test } from 'vitest'
import { charsOf, maxBodyBytes, withinCaps } from './receive-caps'

const caps = { maxSentences: 2, maxSentenceChars: 3, maxTotalChars: 5 }

test('F50-AC19: Given sentences exactly at every cap, When checked, Then they fit', () => {
  expect(withinCaps(['ab🌍', 'cd'], caps)).toBe(true)
})

test('F50-AC19: Given one sentence more than the cap, When checked, Then they do not fit', () => {
  expect(withinCaps(['a', 'b', 'c'], caps)).toBe(false)
})

test('F50-AC19: Given one sentence one character over its cap, When checked, Then they do not fit', () => {
  expect(withinCaps(['abcd'], caps)).toBe(false)
})

test('F50-AC19: Given sentences one character over the total, When checked, Then they do not fit', () => {
  expect(withinCaps(['abc', 'def'], caps)).toBe(false)
})

test('F50-AC19: Given an emoji outside the basic plane, When counted, Then it is one character', () => {
  expect(charsOf(['🌍'])).toBe(1)
})

test('F50-AC19: Given caps, When the largest body is worked out, Then a body of the worst case still fits', () => {
  const json = JSON.stringify({
    target: 'en',
    texts: ['🌍'.repeat(3), '🌍'.repeat(2)],
  })
  const escaped = json.replaceAll('🌍', '\\ud83c\\udf0d')
  expect(new TextEncoder().encode(escaped).length).toBeLessThanOrEqual(
    maxBodyBytes(caps),
  )
})
