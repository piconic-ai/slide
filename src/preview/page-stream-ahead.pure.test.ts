import { expect, test, vi } from 'vitest'
import { frame, origin } from './page-stream-ahead-test-support'

const second = { id: 'b', page: 2 }
const third = { id: 'c', page: 3 }
const ask = {
  type: 'slide:text-request',
  id: 'a',
  originalFirst: true,
  basePage: 1,
  ahead: [second, third],
}
const current = { type: 'slide:text', id: 'a', page: 1, texts: ['空'] }

test('F50-AC198: Given a legacy parent, When it asks for the current page and then a numbered page without markers, Then each reply contains only the requested page', () => {
  const f = frame()
  f.send({ type: 'slide:text-request', id: 'a' })
  f.load()
  f.send({ type: 'slide:text-request', id: 'b', page: 2 })
  expect(f.replies()).toEqual([
    current,
    { type: 'slide:text', ...second, texts: ['海'] },
  ])
})

test('F50-AC198: Given a loading document, When the current question includes two future pages, Then the current reply survives and no page beyond the end is read', () => {
  const f = frame()
  f.send(ask)
  expect(f.replies()).toEqual([])
  f.roots.pop()
  f.load()
  expect(f.replies()).toEqual([
    { ...current, ahead: [{ ...second, texts: ['海'] }] },
  ])
})

test('F50-AC198: Given three future pages, When the bundle arrives, Then only two join the current reply and neither owns the translation', () => {
  const f = frame()
  f.roots.push(f.roots[0])
  f.load()
  f.send({ ...ask, ahead: [...ask.ahead, { id: 'd', page: 4 }] })
  expect(f.replies()).toEqual([
    {
      ...current,
      ahead: [
        { ...second, texts: ['海'] },
        { ...third, texts: ['山'] },
      ],
    },
  ])
  for (const id of ['b', 'a'])
    f.send({ type: 'slide:translation', id, texts: ['Sky'] })
  expect(f.parent.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:translated', id: 'a' },
    origin,
  )
})

test('F50-AC198: Given malformed extras, When a trusted parent asks, Then only matching distinct slots can accompany the current reply', () => {
  const f = frame()
  f.load()
  f.send(ask, { postMessage: vi.fn() })
  f.send(ask, f.parent, 'https://other.example')
  expect(f.replies()).toEqual([])
  for (const change of [
    { basePage: 2 },
    { originalFirst: false },
    { ahead: {} },
    { ahead: [third, second] },
    { ahead: [{ id: 'A', page: 2 }] },
  ]) {
    const before = f.replies().length
    f.send({ ...ask, ...change })
    expect(f.replies()).toHaveLength(before + 1)
    expect(f.replies().at(-1)).toEqual(current)
  }
  f.send({ ...ask, ahead: [{ id: '!', page: 2 }, third] })
  expect(f.replies().at(-1).ahead).toEqual([{ ...third, texts: ['山'] }])
  f.send({ ...ask, ahead: [second, { ...third, id: 'b' }] })
  expect(f.replies().at(-1).ahead).toEqual([{ ...second, texts: ['海'] }])
})

test('F50-AC198: Given an unavailable second page, When its extraction throws, Then the current and third pages still answer', () => {
  const f = frame()
  f.roots[1].closest = () => {
    throw new Error('missing')
  }
  f.send(ask)
  f.load()
  expect(f.replies().at(-1).ahead).toEqual([{ ...third, texts: ['山'] }])
})

test('F50-AC199: Given an empty peitho canvas, When it mounts and page two stalls, Then the current and third pages answer independently', async () => {
  const f = frame(true)
  f.send(ask)
  f.load()
  expect(f.replies()).toEqual([])
  f.mount()
  expect(f.replies()).toEqual([current])
  try {
    await expect
      .poll(() => f.replies())
      .toEqual([current, { type: 'slide:text', ...third, texts: ['山'] }])
    expect(f.fetch).toHaveBeenCalledTimes(3)
  } finally {
    f.file.resolve('海')
  }
  await expect
    .poll(() => f.replies().at(-1))
    .toEqual({
      type: 'slide:text',
      ...second,
      texts: ['海'],
    })
})

test('F50-AC199: Given a two-page peitho manifest, When a new question supersedes a slow bundle, Then no stale or out-of-range reply escapes', async () => {
  const f = frame(true)
  f.slides.pop()
  f.load()
  f.mount()
  f.send(ask)
  try {
    await expect.poll(() => f.fetch.mock.calls.length).toBe(2)
    f.send({ ...ask, id: 'next', ahead: [{ id: 'fresh', page: 2 }] })
  } finally {
    f.file.resolve('海')
  }
  await expect
    .poll(() => f.replies())
    .toEqual([
      current,
      { ...current, id: 'next' },
      { type: 'slide:text', id: 'fresh', page: 2, texts: ['海'] },
    ])
})
