import { expect, test } from 'vitest'
import { holdsTitle } from './viewer-text-translation'

const view = {
  coverFace: null,
  title: '星空',
  translation: {
    caps: { maxSentences: 1, maxSentenceChars: 2, maxTotalChars: 2 },
  },
}

test('F50-AC103: Given a Japanese title at the limit, When opening in English, Then the title is held', () => {
  expect(holdsTitle(view, 'en')).toBe(true)
})

test.each([
  { reason: 'a cover face', change: { coverFace: { imageUrl: null } } },
  { reason: 'a slug fallback', change: { title: null } },
  { reason: 'an English title', change: { title: 'Hi' } },
  {
    reason: 'an author who disabled translation',
    change: { translation: null },
  },
  { reason: 'a title over the limit', change: { title: '星空へ' } },
])(
  'F50-AC98 F50-AC102 F50-AC103: Given $reason, When opening in English, Then the title is not held',
  ({ change }) => {
    expect(holdsTitle({ ...view, ...change }, 'en')).toBe(false)
  },
)
