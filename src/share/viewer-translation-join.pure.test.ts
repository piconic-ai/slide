import { expect, test } from 'vitest'
import {
  detach,
  enqueue,
  pendingPage,
  retryVisit,
  revisit,
  type Entry,
} from './viewer-translation-stream'

const pending = {
  kind: 'pending',
  batch: 1,
  page: 1,
  visit: 2,
  count: 1,
  subscribers: [],
} as const
const demand = { page: 1, rank: 'near', visit: 2, token: 1 } as const

test('F50-AC76: Given different originals at the same page, When a frame joins, Then only the pending sequence is available even at another number', () => {
  const entries = new Map<string, Entry>()
  expect(pendingPage(entries, 'sky')).toBeUndefined()
  const input = { page: 1, sentences: ['sea'] }
  const queued = enqueue(undefined, input, demand)
  entries.set('sea', queued)
  entries.set('sky', pending)
  expect(pendingPage(entries, 'sea', 1)).toBeUndefined()
  expect(pendingPage(entries, 'sky')).toBe(1)
  expect(pendingPage(entries, 'sky', 2)).toBe(2)
  for (const page of [0, -1, 1.5, NaN, Infinity, 2 ** 53])
    expect(pendingPage(entries, 'sky', page)).toBeUndefined()
  expect(detach(queued, demand.token)).toBeUndefined()
  expect(detach(enqueue(pending, input, demand), demand.token)).toEqual(pending)
})

test('F50-AC228: Given a failed sequence, When a frame supplies its own counter, Then only an explicit new visit permits a retry', () => {
  const failed = {
    kind: 'failed',
    visit: 2,
    reason: { kind: 'network' },
  } as const
  for (const visit of [undefined, -1, 2, 2.5, NaN, Infinity, 2 ** 53])
    expect(retryVisit(2, 'current', visit)).toBe(2)
  for (const rank of ['near', 'visible'] as const) {
    expect(revisit(failed, retryVisit(2, rank, 3))).toBe(failed)
    expect(revisit(failed, retryVisit(3, rank))).toBeUndefined()
  }
  expect(revisit(failed, retryVisit(2, 'current', 3))).toBeUndefined()
  const skipped = { kind: 'skipped' } as const
  expect(revisit(skipped, 3)).toBe(skipped)
  expect(pendingPage(new Map([['sky', failed]]), 'sky')).toBeUndefined()
})
