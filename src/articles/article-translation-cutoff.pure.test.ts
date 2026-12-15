import { Parser } from 'htmlparser2'
import { expect, test, vi } from 'vitest'
import { articleTranslation } from './article-translation'

test.each([
  ['pieces', '<p>星</p>'.repeat(41)],
  ['characters', '<p>' + '星'.repeat(1001) + '</p>'],
  ['normalized characters', '<p>' + '星'.repeat(999) + '\u0344</p>'],
])(
  'F50-AC105 F50-AC109: Given too many %s, When collecting an article, Then parsing stops before the next paragraph and no partial batch is returned',
  (_, prefix) => {
    const html = prefix + '<p>未読</p>'
    using text = vi.spyOn(Parser.prototype, 'ontext')
    const result = articleTranslation({ status: 'published', html }, 'en', {
      maxSentences: 200,
      maxSentenceChars: 2000,
      maxTotalChars: 10000,
    })
    expect(result).toBeNull()
    expect(text).toHaveBeenCalled()
    expect(text.mock.calls.some(([start]) => start >= prefix.length)).toBe(
      false,
    )
  },
)
