import { afterEach, expect, test, vi } from 'vitest'
import { reader } from './test-reading-stream'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F50-AC228: Given unsent text, When the page returns before stability, Then it keeps its extraction and generation', () => {
  const { boxes, move, paint, fetch, source } = reader()
  const visit = vi.spyOn(source, 'visit')
  boxes[0].answer()
  boxes[0].post.mockClear()
  vi.advanceTimersByTime(599)
  move(2)
  move(1)
  expect(boxes[0].post).not.toHaveBeenCalled()
  vi.advanceTimersByTime(600)
  paint()
  expect(visit.mock.calls).toEqual([[['空'], false]])
  expect(fetch).toHaveBeenCalledOnce()
})

test('F50-AC228: Given a failed page, When it returns with the same text, Then it extracts once and advances one generation', async () => {
  const { boxes, move, paint, fetch, gate, source } = reader()
  const visit = vi.spyOn(source, 'visit')
  const first = boxes[0].answer()
  vi.advanceTimersByTime(600)
  paint()
  gate.resolve(new Response(null, { status: 429 }))
  await vi.advanceTimersByTimeAsync(0)
  boxes[0].post.mockClear()
  move(1)
  move(2)
  expect(boxes[0].post).not.toHaveBeenCalled()
  move(1)
  move(1)
  expect(boxes[0].answer()).not.toBe(first)
  move(1)
  expect(boxes[0].post.mock.calls.map(([message]) => message.type)).toEqual([
    'slide:page-request',
    'slide:text-request',
  ])
  vi.advanceTimersByTime(600)
  paint()
  expect(visit.mock.calls.filter(([, returned]) => returned)).toEqual([
    [['空'], true],
  ])
  expect(fetch).toHaveBeenCalledTimes(2)
})

test.each([2, 5])(
  'F50-AC232 (一部): Given an unsent subscription, When a position event moves the top to page %i, Then the old subscription ends before dispatch',
  (top) => {
    const { boxes, move, fetch, source } = reader()
    const page = vi.spyOn(source, 'page')
    boxes[0].answer()
    vi.advanceTimersByTime(600)
    const { signal } = page.mock.calls[0][3]
    move(1)
    expect(signal?.aborted).toBe(false)
    move(top)
    expect(signal?.aborted).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  },
)
