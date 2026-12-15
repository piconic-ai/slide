import { expect, test } from 'vitest'
import { translatedPiece } from './article-translation-batches'

test.each([
  ['en', '終わった。', true, 'It ended.', 'It ended. '],
  ['en', '星', true, 'Stars', 'Stars '],
  ['ja', 'It ended.', true, '終わった。', '終わった。'],
  ['en', '星 ', true, 'Stars', 'Stars'],
  ['en', '星', true, 'Stars ', 'Stars '],
  ['en', '星', true, '', ''],
  ['en', '星', true, '  ', ''],
  ['en', '星', false, ' Stars ', 'Stars'],
] as const)(
  'F50-AC110: Given target %s and source "%s" with adjacent continuation %s, When inserting "%s", Then the piece is "%s"',
  (target, source, adjacent, answer, expected) => {
    expect(translatedPiece(target, source, adjacent, answer)).toBe(expected)
  },
)
