import { expect, test } from 'vitest'
import { shouldRenewPreview } from './preview-renewal'

test.each([
  [239, false],
  [240, false],
  [299, true],
  [300, true],
  [301, true],
] as const)(
  'Given a return after %i seconds, renewal is %s',
  (seconds, expected) => {
    expect(shouldRenewPreview(seconds * 1000)).toBe(expected)
  },
)
