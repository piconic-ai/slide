import { afterEach, expect, test, vi } from 'vitest'
import { reader } from './test-reading-stream'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function failFirst() {
  const view = reader()
  const visit = vi.spyOn(view.source, 'visit')
  const retries = () => visit.mock.calls.filter(([, returned]) => returned)
  const id = view.boxes[0].answer()
  async function settle() {
    vi.advanceTimersByTime(600)
    view.paint()
    await vi.advanceTimersByTimeAsync(0)
  }
  view.fetch.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await settle()
  expect(view.fetch).toHaveBeenCalledOnce()
  return { ...view, id, settle, retries }
}

test('F50-AC228: Given a failed page whose frame was removed, When the reader returns to it, Then it asks once more with a new request id', async () => {
  const v = await failFirst()
  v.move(9)
  v.remove(1)
  v.move(1)
  v.move(1)
  const frame = v.mount(1)
  const next = frame.answer()
  expect(next).not.toBe(v.id)
  expect(frame.post.mock.calls.map(([m]) => m.type)).toEqual([
    'slide:page-request',
    'slide:text-request',
  ])
  await v.settle()
  expect(v.retries()).toEqual([[['空'], true]])
  expect(v.fetch).toHaveBeenCalledTimes(2)
  await v.finish(1)
  expect(frame.post.mock.lastCall![0]).toEqual({
    type: 'slide:translation',
    id: next,
    texts: ['Sky'],
  })
})

test('F50-AC228: Given a failed page, When its frame is recreated at the same position, Then no retry starts', async () => {
  const v = await failFirst()
  v.remove(1)
  v.mount(1).answer()
  v.move(1)
  await v.settle()
  v.move(1)
  await v.settle()
  expect(v.retries()).toEqual([])
  expect(v.fetch).toHaveBeenCalledOnce()
})

test('F50-AC228: Given repeated failures, When the frame returns before the position event, Then each return allows just one retry', async () => {
  const v = await failFirst()
  for (const count of [2, 3]) {
    v.move(9)
    v.remove(1)
    const frame = v.mount(1)
    frame.answer()
    v.move(1)
    v.fetch.mockResolvedValueOnce(new Response(null, { status: 429 }))
    await v.settle()
    v.move(1)
    await v.settle()
    expect(v.fetch).toHaveBeenCalledTimes(count)
    expect(v.retries()).toHaveLength(count - 1)
    const requests = frame.post.mock.calls.filter(
      ([m]) => m.type === 'slide:text-request',
    )
    expect(requests).toHaveLength(1)
  }
})

test('F50-AC228: Given another viewer request answered the failed text, When the frame returns, Then it applies the answer without advancing the generation', async () => {
  const v = await failFirst()
  v.move(9)
  v.remove(1)
  void v.source.page(9, ['空'], 'current', { normalized: ['空'], visit: 1 })
  v.paint()
  await v.finish(9)
  v.move(1)
  const frame = v.mount(1)
  const id = frame.answer()
  await v.settle()
  expect(frame.post.mock.lastCall![0]).toEqual({
    type: 'slide:translation',
    id,
    texts: ['Sky'],
  })
  expect(v.retries()).toEqual([])
  expect(v.fetch).toHaveBeenCalledTimes(2)
})

test('F50-AC228: Given a recreated page with different text, When it returns, Then the previous failure cannot advance its generation', async () => {
  const v = await failFirst()
  v.move(9)
  v.remove(1)
  v.move(1)
  v.mount(1).answer(['海'])
  await v.settle()
  expect(v.retries()).toEqual([])
  expect(v.fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(String(v.fetch.mock.calls[1][1].body)).pages).toEqual([
    { page: 1, texts: ['海'] },
  ])
})
