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

test('Given no queued pages, When selecting a batch, Then no stream starts', () => {
  expect(nextChunk(queue(), [], caps, 1, 100).kind).toBe('wait')
})

test('Given five or six queued pages, When selecting a batch, Then at most five pages are sent and the rest stay queued', () => {
  const five = [1, 2, 3, 4, 5]
  expect(start(queue(...five)).pages).toEqual(five.map(input))
  const first = start(queue(...five, 6))
  expect(first.pages).toEqual(five.map(input))
  expect(start(first.entries, 2).pages).toEqual([input(6)])
})

test('F50-AC229: Given nearby pages, When one becomes current and another visible, Then the current page leads followed by the visible page', () => {
  const items = queue(3, 2, 1)
  items.set(
    '1',
    enqueue(items.get('1'), input(1), { ...demand(1, 'current'), token: 9 }),
  )
  items.set('2', enqueue(items.get('2'), input(2), demand(2, 'visible')))
  expect(start(items).pages).toEqual([input(1), input(2), input(3)])
})

test('Given different texts for one page number, When selecting batches, Then the number occurs only once per batch', () => {
  const items = queue(1)
  const other = { page: 1, sentences: ['two'] }
  items.set('other', enqueue(undefined, other, demand(1)))
  const first = start(items)
  expect(first.pages).toEqual([input(1)])
  expect(start(first.entries, 2).pages).toEqual([other])
})

test('F50-AC197: Given pages at and one character over the limit, When selecting a batch, Then only the oversized page is skipped', () => {
  const { pages, entries } = start(queue(1000, 100))
  expect(pages).toEqual([input(100)])
  expect(entries.get('1000')).toEqual({ kind: 'skipped' })
})

test('Given two subscribers to a queued page, When they detach, Then only the last departure removes the page', () => {
  const first = enqueue(undefined, input(1), demand(1))
  const both = enqueue(first, input(1), { ...demand(1), token: 2 })
  const remaining = detach(both, 1)
  expect(remaining?.kind).toBe('queued')
  expect(detach(remaining!, 2)).toBeUndefined()
})

test('F50-AC203: Given a saved translation and a skipped page, When requested alongside a new page, Then the saved result is immediately available and only the new page is sent', () => {
  const saved = { kind: 'translated', texts: ['one'] } as const
  const skipped = { kind: 'skipped' } as const
  const items = queue(3)
  items.set('1', enqueue(saved, input(1), demand(1, 'current')))
  items.set('2', enqueue(skipped, input(2), demand(2)))
  expect(items.get('1')).toBe(saved)
  expect(items.get('2')).toBe(skipped)
  expect(start(items).pages).toEqual([input(3)])
})

test('F50-AC197: Given a translation reporting the target language as its source, When it arrives, Then only that page fails with a language mismatch', () => {
  const { entries, batch } = start(queue(1, 2))
  const event = {
    event: 'page',
    page: 1,
    status: 'translated',
    source: 'en',
    texts: ['one'],
  } as const
  const next = accept(entries, batch, event, 'en', 1)
  expect(next.get('1')).toMatchObject({
    kind: 'failed',
    reason: { kind: 'mismatch' },
  })
  expect(next.get('2')).toEqual(entries.get('2'))
  const valid = { ...event, page: 2, source: 'ja', texts: ['two'] } as const
  expect(accept(next, batch, valid, 'en', 2).get('2')).toEqual({
    kind: 'translated',
    texts: ['two'],
  })
})

test('Given two active streams, When a third page is needed, Then only an unsubscribed stream can be cancelled and no third stream starts before closure', () => {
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

test('F50-AC196 F50-AC197: Given pending pages, When duplicate, foreign, mismatched and valid results arrive, Then only each matching first result settles its own page', () => {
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

test('F50-AC228: Given translated, skipped and failed pages, When a page repeats, is revisited or auto is reselected, Then only revisited or reselected failures retry', () => {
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
