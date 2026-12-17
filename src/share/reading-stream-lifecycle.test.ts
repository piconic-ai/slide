import { afterEach, expect, test, vi } from 'vitest'
import { reader } from './test-reading-stream'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function start() {
  const view = reader(200)
  const [first, second] = view.boxes
  const old = first.answer(['海'])
  const id = second.answer()
  vi.advanceTimersByTime(600)
  view.paint()
  expect(view.fetch).toHaveBeenCalledOnce()
  return { ...view, first, second, old, id }
}

test('F50-AC194 F50-AC195 F50-AC196: Given two visible frames, When the second result arrives first and the first document reloads, Then only the live frame updates immediately', async () => {
  const { first, second, id, old, finish, onShown } = start()
  expect(second.post.mock.lastCall![0]).toEqual({
    type: 'slide:text-request',
    id,
    originalFirst: true,
  })
  await finish(2, () => {
    expect(second.post.mock.lastCall![0]).toEqual({
      type: 'slide:translation',
      id,
      texts: ['Sky'],
    })
    first.firstElementChild.dispatchEvent(new Event('load'))
    first.report({ type: 'slide:translated', id: old })
    second.report({ type: 'slide:translated', id: old })
    expect(onShown).not.toHaveBeenCalled()
    second.report({ type: 'slide:translated', id })
    second.report({ type: 'slide:translated', id })
    expect(onShown).toHaveBeenCalledOnce()
  })
  expect(first.post.mock.lastCall![0].type).toBe('slide:page-request')
})

test.each(['load', 'src', 'window', 'box', 'verification', 'stop', 'dispose'])(
  'F50-AC196: Given an issued page, When %s invalidates its destination, Then a late result cannot reach it',
  async (reason) => {
    const { first, boxes, controls, finish, sync, onShown, old } = start()
    const frame = first.firstElementChild
    if (reason === 'load') frame.dispatchEvent(new Event('load'))
    if (reason === 'src') frame.src += '2'
    if (reason === 'window') frame.contentWindow = { postMessage: vi.fn() }
    if (reason === 'box') boxes.reverse()
    if (reason === 'verification') {
      frame.hasAttribute = () => true
      sync()
      frame.hasAttribute = () => false
      sync()
    }
    if (reason === 'stop') {
      controls.stop()
      expect(boxes[9].post.mock.lastCall![0].type).toBe('slide:original')
    }
    if (reason === 'dispose') controls.dispose()
    await finish(1)
    first.report({ type: 'slide:translated', id: old })
    const messages = first.post.mock.calls.map(([m]) => m.type)
    expect(messages).not.toContain('slide:translation')
    expect(onShown).not.toHaveBeenCalled()
  },
)

test('F50-AC196: Given rejected text, When the page repeats or a late acknowledgement arrives, Then it stays original for this visit', async () => {
  const { second, id, finish, onShown, move } = start()
  await finish(2)
  second.report({ type: 'slide:translation-rejected', id })
  second.post.mockClear()
  second.report({ type: 'slide:translated', id })
  second.report({ type: 'slide:page', page: 2 })
  move(1)
  expect(onShown).not.toHaveBeenCalled()
  expect(second.post).not.toHaveBeenCalled()
  move(5)
  move(1)
  expect(second.answer()).not.toBe(id)
})
