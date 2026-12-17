import { expect, test } from 'vitest'
import {
  accept,
  detach,
  enqueue,
  finish,
  nextChunk,
  revisit,
  type Entry,
  type Rank,
} from './viewer-translation-stream'

const caps = { maxSentences: 10, maxSentenceChars: 3, maxTotalChars: 30 }
const demand = (page: number, rank: Rank = 'near') => ({
  page,
  rank,
  token: page,
  visit: 1,
})
const input = (page: number) => ({ page, sentences: [String(page)] })
function queue(...pages: number[]) {
  return new Map(
    pages.map((p) => [String(p), enqueue(undefined, input(p), demand(p))]),
  )
}

function start(entries: Map<string, Entry>, id = 1) {
  const plan = nextChunk(entries, [], caps, id, 100)
  if (plan.kind !== 'start') throw new Error('Expected a batch')
  return plan
}

test('F50-AC197: Given unordered pages with duplicate numbers and an oversized page, When a batch is selected, Then the current page leads and only fitting unique pages are sent', () => {
  expect(nextChunk(queue(), [], caps, 1, 100).kind).toBe('wait')
  expect(start(queue(1, 2, 3, 4, 5)).pages).toHaveLength(5)
  const items = queue(6, 5, 4, 3, 2, 1, 100, 1000)
  items.set(
    '1',
    enqueue(items.get('1'), input(1), { ...demand(1, 'current'), token: 9 }),
  )
  items.set('2', enqueue(items.get('2'), input(2), demand(2, 'visible')))
  items.set('other', enqueue(undefined, input(6), demand(6)))
  const { pages, entries } = start(items)
  expect(pages.map((p) => p.page)).toEqual([1, 2, 6, 5, 4])
  expect(entries.get('1000')?.kind).toBe('skipped')
  expect(start(entries, 2).pages.map((p) => p.page)).toEqual([3, 100, 6])
  expect(detach(items.get('other')!, 6)).toBeUndefined()
})

test('F50-AC196 F50-AC228: Given two active streams, When a third page is needed, Then only an unsubscribed stream can be cancelled and no third stream starts before closure', () => {
  const first = start(queue(1))
  const items = first.entries
  items.set('2', enqueue(undefined, input(2), demand(2)))
  expect(nextChunk(items, [first.batch], caps, 2, 100).kind).toBe('wait')
  items.set('2', enqueue(undefined, input(2), demand(2, 'current')))
  const second = nextChunk(items, [first.batch], caps, 2, 100)
  if (second.kind !== 'start') throw new Error('Expected a second batch')
  const active = [first.batch, second.batch]
  const pending = second.entries
  pending.set('3', enqueue(undefined, input(3), demand(3, 'current')))
  const plan = () => nextChunk(pending, active, caps, 3, 100)
  expect(plan().kind).toBe('wait')
  pending.set('1', detach(pending.get('1')!, 1)!)
  expect(plan()).toMatchObject({ kind: 'cancel', id: 1 })
  expect(plan().kind).toBe('cancel')
  expect(nextChunk(pending, [second.batch], caps, 3, 100).kind).toBe('start')
})

test('F50-AC196 F50-AC197 F50-AC203: Given pending pages, When duplicate, foreign, mismatched and valid results arrive, Then only each matching first result settles its own page', () => {
  const { entries, batch } = start(queue(1, 2, 3, 4))
  const event = {
    event: 'page',
    page: 4,
    status: 'translated',
    source: 'ja',
    texts: ['four'],
  } as const
  expect(accept(entries, batch, event, 'en', 100)).toBe(entries)
  expect(accept(entries, { ...batch, id: 0 }, event, 'en', 99)).toBe(entries)
  expect(accept(entries, batch, { ...event, page: 9 }, 'en', 99)).toBe(entries)
  const next = accept(entries, batch, event, 'en', 99)
  expect(finish(next.get('4')!, batch, { kind: 'timeout' })).toEqual(
    next.get('4'),
  )
  expect(finish(entries.get('1')!, { ...batch, id: 0 })).toEqual(
    entries.get('1'),
  )
  expect(next.get('4')).toEqual({ kind: 'translated', texts: ['four'] })
  expect(accept(next, batch, { ...event, texts: ['late'] }, 'en', 99)).toBe(
    next,
  )
  for (const texts of [[], ['a', 'b']]) {
    const bad = accept(next, batch, { ...event, page: 2, texts }, 'en', 99)
    expect(bad.get('2')).toMatchObject({ reason: { kind: 'mismatch' } })
    expect(bad.get('4')).toEqual(next.get('4'))
  }
  expect(finish(next.get('1')!, batch)).toMatchObject({
    reason: { kind: 'incomplete' },
  })
})

test('F50-AC204 F50-AC228: Given translated, skipped and failed pages, When a page repeats, is revisited or auto is reselected, Then only revisited or reselected failures retry', () => {
  const { entries, batch } = start(queue(1, 2, 3))
  const page = { event: 'page', page: 1 } as const
  const one = accept(
    entries,
    batch,
    { ...page, status: 'translated', texts: ['a'], source: 'ja' },
    'en',
    1,
  )
  const two = accept(
    one,
    batch,
    { ...page, page: 2, status: 'skipped' },
    'en',
    2,
  )
  const all = accept(
    two,
    batch,
    { ...page, page: 3, status: 'failed' },
    'en',
    3,
  )
  const failed = all.get('3')!
  expect(failed).toMatchObject({ kind: 'failed', reason: { kind: 'page' } })
  expect(enqueue(revisit(failed, 1), input(3), demand(3))).toBe(failed)
  for (const visit of [2, 3]) {
    expect(revisit(all.get('1')!, visit)?.kind).toBe('translated')
    expect(revisit(all.get('2')!, visit)?.kind).toBe('skipped')
    expect(
      enqueue(revisit(failed, visit), input(3), { ...demand(3), visit }).kind,
    ).toBe('queued')
  }
})
