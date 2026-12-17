import { expect, test } from 'vitest'
import {
  nextReadingTranslation,
  readingDelay,
  readingRank,
  readingReturn,
  readingTranslationPages,
  readingTranslationView,
  type ReadingCandidate,
} from './reading-translation'
import { readingWindow } from './reading-window'

const input = { count: 30, stride: 100, viewportHeight: 200, scrollTop: 300 }
const range = readingWindow(input)
const view = readingTranslationView(input, null, 0)!
const queued = (page: number): ReadingCandidate => ({
  kind: 'stream-queued',
  page,
  id: String(page),
  texts: [' 空 '],
  normalized: ['空'],
})

test('F50-AC229 (一部) F50-AC232 (一部): Given changing window edges, When the view settles for 600 ms, Then visible pages precede nearby pages and retained pages stay out', () => {
  const frames = [9, 8, 7, 6, 5, 4, 3, 2, 1, 3].map(queued)
  let previous = view
  for (let i = 1; i <= 20; i++) {
    const moved = { ...input, scrollTop: 300 + i * 100 }
    previous = readingTranslationView(moved, previous, i * 100)!
    expect(readingDelay(previous, frames, i * 100)).toBe(600)
  }
  const back = readingTranslationView(input, previous, 2100)!
  expect(readingTranslationPages(back, range, frames, 2699)).toEqual([])
  expect(readingDelay(back, frames, 2699)).toBe(1)
  expect(readingDelay(back, frames, 2700)).toBe(0)
  expect(readingTranslationPages(back, range, frames, 2700)).toEqual([
    4, 5, 3, 6, 2, 7, 8,
  ])
  expect(readingRank(back, range, 5)).toBe('visible')
  expect(readingRank(back, range, 8)).toBe('near')
  expect(readingRank(back, range, 9)).toBeUndefined()
})

test('F50-AC232 (一部): Given empty or invalid candidates, When the window settles, Then nothing is sent', () => {
  for (const pages of [[], [1, 9], [NaN, 3.5, -1]])
    expect(
      readingTranslationPages(view, range, pages.map(queued), 600),
    ).toEqual([])
  expect(readingRank(view, range, NaN)).toBeUndefined()
  expect(readingTranslationView({ ...input, stride: 0 }, view, 0)).toBeNull()
})

test('F50-AC229 (一部): Given a silent visible frame, When extraction ends or expires, Then nearby pages can proceed', () => {
  const empty = { kind: 'original', page: 4 } as const
  expect(readingDelay(view, [empty, queued(6)], 29999)).toBe(1)
  expect(readingDelay(view, [empty, queued(6)], 30000)).toBe(0)
  expect(readingDelay(view, [empty, { ...empty, page: 5 }], 600)).toBe(0)
})

test('F50-AC228: Given a failed visible page, When its neighbor remains visible, Then only the page that left can return', () => {
  const next = { ...view, top: 5, bottom: 6 }
  expect(readingReturn(null, view, 4)).toBe(false)
  expect(readingReturn(next, view, 4)).toBe(true)
  expect(readingReturn(next, view, 5)).toBe(false)
  const request = { kind: 'waiting-answer', id: '4', page: 4 } as const
  const failure = { ...request, kind: 'failed', candidate: queued(4) } as const
  expect(nextReadingTranslation(request, failure).kind).toBe('failed')
  const old = { ...failure, id: 'old' }
  expect(nextReadingTranslation(request, old)).toBe(request)
})
