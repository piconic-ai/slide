import { expect, test } from 'vitest'
import { readingRetry, type ReadingCandidate } from './reading-translation'

test('F50-AC228: Given a returning page, When checking its text, Then only a previously visible failure needs extraction', () => {
  const away = { top: 2, bottom: 2, since: 0 }
  const back = { top: 1, bottom: 1, since: 600 }
  const candidate: ReadingCandidate = {
    kind: 'stream-queued',
    id: '1',
    page: 1,
    texts: [' 空 '],
    normalized: ['空'],
  }
  const failed = { kind: 'failed', page: 1, candidate } as const
  expect(readingRetry(away, back, candidate, true)).toBeUndefined()
  expect(readingRetry(away, back, failed, false)).toBeUndefined()
  expect(readingRetry(back, back, failed, true)).toBeUndefined()
  expect(readingRetry(away, back, failed, true)).toEqual([' 空 '])
})
