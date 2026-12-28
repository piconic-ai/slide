import { expect, test } from 'vitest'
import { cardPhase } from './end-card'

test.each([
  [1, null, false, false, 'hide'],
  [1, 2, false, false, 'hide'],
  [2, 2, true, false, 'hide'],
  [2, 2, false, true, 'keep'],
  [1, 1, false, false, 'arm'],
] as const)(
  'F48-AC22/33/38: Given page %s of %s, dismissed=%s and open=%s, when reported, then %s',
  (page, total, dismissed, open, wanted) => {
    expect(cardPhase(page, total, dismissed, open)).toBe(wanted)
  },
)
