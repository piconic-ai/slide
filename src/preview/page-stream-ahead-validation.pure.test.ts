import { expect, test } from 'vitest'
import { aheadRequests } from '../share/viewer-translation-prefetch'
import { frame } from './page-stream-ahead-test-support'

const current = { id: 'First', page: 1 }
const second = { id: 'Next-B', page: 2 }
const third = { id: 'Next-C', page: 3 }
const ask = {
  type: 'slide:text-request',
  id: current.id,
  originalFirst: true,
  basePage: current.page,
  ahead: [second, third],
}

test('F50-AC198: Given mixed-case IDs, When the frame answers a bundle, Then it echoes each ID exactly as requested', () => {
  const f = frame()
  f.send(ask)
  f.load()
  expect(f.replies()).toEqual([
    {
      type: 'slide:text',
      ...current,
      texts: ['空'],
      ahead: [
        { ...second, texts: ['海'] },
        { ...third, texts: ['山'] },
      ],
    },
  ])
})

test('F50-AC199: Given mixed-case peitho IDs, When the next page arrives separately, Then its reply preserves its requested ID', async () => {
  const f = frame(true)
  f.load()
  f.mount()
  f.send({ ...ask, ahead: [second] })
  f.file.resolve('海')
  await expect.poll(f.replies).toEqual([
    { type: 'slide:text', ...current, texts: ['空'] },
    { type: 'slide:text', ...second, texts: ['海'] },
  ])
})

test.each(['slide:translation-release', 'slide:original', 'turn'])(
  'F50-AC196 F50-AC198: Given a deferred bundle, When %s invalidates it before loading finishes, Then neither current nor future questions resume',
  (action) => {
    const f = frame()
    f.send(ask)
    if (action === 'turn') {
      // Returning before load must not revive the first visit.
      f.turn(2)
      f.turn(1)
    } else f.send({ type: action })
    f.load()
    expect(f.replies()).toEqual([])
    f.send({ type: ask.type, id: 'fresh', originalFirst: true })
    expect(f.replies()).toEqual([
      { type: 'slide:text', id: 'fresh', page: 1, texts: ['空'] },
    ])
  },
)

test.each([
  { name: 'two valid slots', total: 3, ahead: ask.ahead },
  { name: 'past the end', total: 2, ahead: ask.ahead },
  { name: 'current ID', total: 3, ahead: [{ ...second, id: 'FIRST' }, third] },
  {
    name: 'duplicate ID',
    total: 3,
    ahead: [second, { ...third, id: 'next-b' }],
  },
  { name: 'a gap', total: 3, ahead: [third] },
  { name: 'an invalid ID', total: 3, ahead: [{ ...second, id: '!' }, third] },
  {
    name: 'a third slot',
    total: 4,
    ahead: [...ask.ahead, { id: 'D', page: 4 }],
  },
])(
  'F50-AC198: Given $name, When the parent and frame validate the same bundle, Then the accepted IDs and page numbers match',
  ({ total, ahead }) => {
    const f = frame()
    if (total === 4) f.roots.push(f.roots[0])
    f.roots.length = total
    f.load()
    f.send({ ...ask, ahead })
    expect(f.replies()).toHaveLength(1)
    const accepted = aheadRequests(current, total, ahead)
    const returned: (typeof current)[] = f.replies()[0].ahead ?? []
    expect(returned.map(({ id, page }) => ({ id, page }))).toEqual(accepted)
  },
)
