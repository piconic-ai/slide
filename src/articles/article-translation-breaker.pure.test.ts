import { expect, test } from 'vitest'
import {
  translationFailures,
  translationHalted,
} from './article-translation-breaker'

test.each([
  { answer: null },
  { answer: [] },
  { answer: [''] },
  { answer: ['  '] },
  { answer: ['One', 'Two'] },
])(
  'F50-AC110 F50-AC114: Given an invalid reply #%#, When it repeats, Then only the third consecutive failure stops new requests',
  ({ answer }) => {
    let failures = 0
    for (const halted of [false, false, true]) {
      failures = translationFailures(failures, answer, 1)
      expect(translationHalted(failures)).toBe(halted)
    }
  },
)

test('F50-AC110 F50-AC114: Given two failures, When a complete answer arrives, Then two more failures still allow another request', () => {
  const reset = translationFailures(2, ['One', 'Two'], 2)
  expect(reset).toBe(0)
  const first = translationFailures(reset, ['One', ' '], 2)
  expect(translationHalted(translationFailures(first, null, 2))).toBe(false)
})
