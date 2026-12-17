import { expect, test } from 'vitest'
import {
  readingFailureVisit,
  readingRetryAction,
  type ReadingFailure,
} from './reading-translation'

const home = { top: 1, bottom: 1, since: 0 }
const away = { top: 9, bottom: 9, since: 600 }
const texts = [' 空 ', '海']
const state: ReadingFailure['state'] = {
  kind: 'failed',
  page: 1,
  candidate: {
    kind: 'stream-queued',
    page: 1,
    id: 'old',
    texts,
    normalized: ['空', '海'],
  },
}

test('F50-AC228: Given a failure outside the viewport, When the page first appears, Then only a subsequent return permits a retry', () => {
  const failure: ReadingFailure = { state, visit: 'unseen' }
  expect(readingFailureVisit(away, away, failure)).toBe('unseen')
  failure.visit = readingFailureVisit(away, home, failure)
  expect(failure.visit).toBe('seen')
  expect(readingRetryAction(failure, texts, false)).toBe('keep')
  failure.visit = readingFailureVisit(home, away, failure)
  expect(readingFailureVisit(away, home, failure)).toBe('returned')
})

test('F50-AC228: Given a return before remount, When the position repeats or becomes unavailable, Then the retry survives until the page leaves', () => {
  const failure: ReadingFailure = { state, visit: 'returned' }
  expect(readingFailureVisit(home, home, failure)).toBe('returned')
  expect(readingFailureVisit(home, null, failure)).toBe('returned')
  expect(readingFailureVisit(home, away, failure)).toBe('seen')
})

test('F50-AC228: Given a returned failure, When the new frame extracts text, Then only the exact unanswered sequence advances', () => {
  const failure: ReadingFailure = { state, visit: 'returned' }
  expect(readingRetryAction(failure, [...texts], false)).toBe('advance')
  expect(readingRetryAction(failure, texts, true)).toBe('forget')
  for (const changed of [[], ['空', '海'], ['海', ' 空 '], [...texts, '海']])
    expect(readingRetryAction(failure, changed, false)).toBe('forget')
})
