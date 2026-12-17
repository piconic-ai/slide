import { afterEach, expect, test, vi } from 'vitest'
import { reader } from './test-reading-stream'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F50-AC76 F50-AC195 F50-AC200: Given waiting frames, When advancing one page per second, Then applied translations persist and upcoming frames share pending and cached answers', async () => {
  const { source, boxes, paint, fetch, finish, move } = reader(200)
  const texts = ['空']
  void source.page(1, ['海'], 'current', { normalized: ['海'] })
  void source.page(2, texts, 'near', { normalized: texts })
  boxes[0].answer(['海'])
  boxes[1].answer()
  const id = boxes[2].answer()
  const sea = boxes[5].answer(['海'])
  const sky = boxes[6].answer()
  paint()
  await finish(
    2,
    () => {
      expect(boxes[0].post.mock.lastCall![0].type).toBe('slide:text-request')
      expect(boxes[1].post.mock.lastCall![0].type).toBe('slide:translation')
      expect(boxes[2].post.mock.lastCall![0]).toEqual({
        type: 'slide:translation',
        id,
        texts: ['Sky'],
      })
      boxes[2].applied(id)
      boxes[2].post.mockClear()
      vi.advanceTimersByTime(1000)
      expect(boxes[5].post.mock.lastCall![0].type).toBe('slide:text-request')
      move(2)
      vi.advanceTimersByTime(600)
      paint()
    },
    1,
  )
  expect(boxes[5].post.mock.lastCall![0]).toEqual({
    type: 'slide:translation',
    id: sea,
    texts: ['Sea'],
  })
  vi.advanceTimersByTime(400)
  move(3)
  expect(boxes[6].post.mock.lastCall![0]).toEqual({
    type: 'slide:translation',
    id: sky,
    texts: ['Sky'],
  })
  for (const page of [4, 5, 6, 7]) {
    vi.advanceTimersByTime(1000)
    move(page)
    paint()
  }
  expect(boxes[2].post).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledOnce()
})

test('F50-AC229 (一部) F50-AC232 (一部): Given early nearby text, When visible text arrives, Then it leads the batch and retained frames stay out', () => {
  const { boxes, paint, fetch } = reader()
  boxes[1].answer(['海'])
  boxes[4].answer(['山'])
  vi.advanceTimersByTime(600)
  paint()
  expect(fetch).not.toHaveBeenCalled()
  boxes[0].answer([' 空 '])
  paint()
  expect(JSON.parse(String(fetch.mock.calls[0][1].body)).pages).toEqual([
    { page: 1, texts: ['空'] },
    { page: 2, texts: ['海'] },
  ])
})

test.each([NaN, 2])(
  'F50-AC232 (一部): Given a silent position change to %s, When the timer and dispatch remeasure, Then neither sends the stale page',
  async (top) => {
    const { boxes, move, paint, fetch, source } = reader()
    const page = vi.spyOn(source, 'page')
    boxes[0].answer()
    vi.advanceTimersByTime(599)
    move(top, false)
    vi.advanceTimersByTime(1)
    expect(page).not.toHaveBeenCalled()
    paint()
    expect(fetch).not.toHaveBeenCalled()
    move(1)
    boxes[0].answer()
    vi.advanceTimersByTime(600)
    expect(page).toHaveBeenCalledOnce()
    move(top, false)
    paint()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).not.toHaveBeenCalled()
  },
)

test('F50-AC228: Given a failed page, When it repeats then leaves and returns, Then only the return extracts again and retries once', async () => {
  const { boxes, move, paint, fetch, gate } = reader()
  const first = boxes[0].answer()
  vi.advanceTimersByTime(600)
  paint()
  gate.resolve(new Response(null, { status: 429 }))
  await vi.advanceTimersByTimeAsync(0)
  move(1)
  move(2)
  paint()
  expect(fetch).toHaveBeenCalledOnce()
  move(1)
  expect(boxes[0].answer()).not.toBe(first)
  vi.advanceTimersByTime(600)
  paint()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('F50-AC196 F50-AC232 (一部): Given a queued and an issued page, When both leave, Then only the issued result survives for reentry', async () => {
  const { boxes, move, paint, fetch, finish } = reader()
  boxes[0].answer()
  vi.advanceTimersByTime(600)
  paint()
  boxes[1].answer(['海'])
  move(9)
  paint()
  await finish(1)
  expect(fetch).toHaveBeenCalledOnce()
  expect(boxes[0].post.mock.lastCall![0].type).toBe('slide:text-request')
  move(1)
  expect(boxes[0].post.mock.lastCall![0].type).toBe('slide:translation')
  paint()
  expect(fetch).toHaveBeenCalledOnce()
})
