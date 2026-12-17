import { expect, test } from 'vitest'
import { MAX_PAGE } from './path'
import { aheadRequests } from './viewer-translation-prefetch'

const current = { id: 'a', page: 1 }
const second = { id: 'b', page: 2 }
const third = { id: 'c', page: 3 }
const ahead = [second, third]

test('F50-AC198: Given a known end, When validating future questions, Then at most the next two positions survive', () => {
  expect(aheadRequests(current, 1, ahead)).toEqual([])
  expect(aheadRequests(current, 2, ahead)).toEqual([second])
  expect(aheadRequests(current, 4, [...ahead, { id: 'd', page: 4 }])).toEqual(
    ahead,
  )
  expect(aheadRequests(current, 3, [third, second])).toEqual([])
  expect(aheadRequests(current, 3, [second, second])).toEqual([second])
  const last = { id: 'z', page: MAX_PAGE }
  const before = { id: 'a', page: MAX_PAGE - 1 }
  expect(aheadRequests(before, MAX_PAGE, [last])).toEqual([last])
})

test('F50-AC198: Given absent or invalid bounds, When validating a bundle, Then no future pages are requested', () => {
  for (const total of [null, 0, NaN, 2.5, MAX_PAGE + 1])
    expect(aheadRequests(current, total, ahead)).toEqual([])
  for (const page of [0, -1, 1.5, NaN, MAX_PAGE + 1])
    expect(aheadRequests({ id: 'a', page }, 3, ahead)).toEqual([])
  for (const value of [null, undefined, {}, [], 'bad'])
    expect(aheadRequests(current, 3, value)).toEqual([])
})

test('F50-AC198: Given invalid or duplicate IDs, When checking slots, Then only valid distinct questions remain', () => {
  for (const id of ['', 'A', 'b!', 'x'.repeat(65), 7, null]) {
    expect(aheadRequests(current, 3, [{ id, page: 2 }, third])).toEqual([third])
  }
  expect(aheadRequests(current, 3, [second, { id: 'B', page: 3 }])).toEqual([
    second,
  ])
  const id = 'x'.repeat(64)
  expect(aheadRequests(current, 3, [{ id, page: 2 }])).toEqual([
    { id, page: 2 },
  ])
})
