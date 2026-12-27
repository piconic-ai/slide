import { expect, test, vi } from 'vitest'
import { createPendingDeletes, type DeleteResult } from './pending-delete'

function setup() {
  const jobs = new Map<() => void, number>()
  let now = 0
  const commit = vi
    .fn<() => Promise<DeleteResult>>()
    .mockResolvedValue('deleted')
  const onFailure = vi.fn()
  const controller = createPendingDeletes({
    delayMs: 5000,
    commit,
    onFailure,
    schedule(run, delay) {
      jobs.set(run, now + delay)
      return run
    },
    cancel(run: () => void) {
      jobs.delete(run)
    },
  })
  function advance(ms: number) {
    now += ms
    for (const [run, due] of jobs) if (due <= now) run()
  }
  return { controller, commit, onFailure, advance }
}
const note = (id: string, page: number | null = null) => ({ id, page })

test('Given two notes, when both are removed, then subscribers see the latest undoable note last', () => {
  const { controller: c } = setup()
  const a = note('a', 3),
    b = note('b')
  const snapshots: string[][] = []
  const unsubscribe = c.subscribe(() =>
    snapshots.push(c.getPending().map((e) => e.id)),
  )
  c.remove(a)
  c.remove(b)
  expect(c.pendingOnPage(3)).toBe(a)
  expect(c.pendingOnPage(null)).toBe(b)
  expect(c.pendingOnPage(4)).toBeUndefined()
  c.undo('b')
  unsubscribe()
  c.undo('a')
  expect(snapshots).toEqual([['a'], ['a', 'b'], ['a']])
  expect(c.isPending('b')).toBe(false)
})

test('Given a duplicate press, when undone and removed again, then the same id gets a fresh five seconds', async () => {
  const { controller: c, commit, advance } = setup()
  const a = note('a'),
    duplicate = note('a')
  c.remove(a)
  advance(4000)
  c.remove(duplicate)
  expect(c.getPending()).toEqual([a])
  const told = vi.fn()
  c.subscribe(told)
  c.undo('a')
  c.undo('a')
  expect(told.mock.calls).toEqual([[undefined]])
  c.remove(a)
  advance(4999)
  expect(commit).not.toHaveBeenCalled()
  advance(1)
  expect(commit.mock.calls).toEqual([['a', { keepalive: true }]])
  await c.commitNow('a')
  expect(c.isPending('a')).toBe(false)
})

test('Given an expired timer, when undo and same-page creation race the request, then undo does nothing and creation can await the original delete', async () => {
  const { controller: c, commit, advance } = setup()
  const request = Promise.withResolvers<DeleteResult>()
  commit.mockReturnValue(request.promise)
  const a = note('a', 1)
  c.remove(a)
  advance(5000)
  c.undo('a')
  expect(c.isPending('a')).toBe(true)
  c.remove(a)
  expect(c.getPending()).toEqual([])
  expect(c.pendingOnPage(1)).toBe(a)
  const completion = c.commitNow(a.id)
  request.resolve('deleted')
  expect(await completion).toBe('deleted')
  expect(c.pendingOnPage(1)).toBeUndefined()
  expect(commit).toHaveBeenCalledOnce()
})

test('Given two pending notes, when leaving the page, then both commit with keepalive and an already deleted note stays deleted', async () => {
  const { controller: c, commit, onFailure, advance } = setup()
  commit.mockResolvedValueOnce('gone')
  const told = vi.fn()
  c.remove(note('a'))
  c.remove(note('b'))
  c.subscribe(told)
  expect(await c.commitAll()).toEqual(['gone', 'deleted'])
  advance(5000)
  expect(commit.mock.calls).toEqual([
    ['a', { keepalive: true }],
    ['b', { keepalive: true }],
  ])
  // Each is told of by its ID once it is gone for good.
  expect(told.mock.calls).toEqual([[undefined], [undefined], ['a'], ['b']])
  expect(onFailure).not.toHaveBeenCalled()
  expect(await c.commitAll()).toEqual([])
  expect(await c.commitNow('missing')).toBeUndefined()
})

test.each(['failed', 'rejected'])(
  'Given a %s delete, when two callers flush it, then it is told once that the note is back, and once that it failed',
  async (outcome) => {
    const { controller: c, commit, onFailure } = setup()
    const a = note('a')
    if (outcome === 'failed') commit.mockResolvedValue('failed')
    else commit.mockRejectedValue(new Error('offline'))
    c.remove(a)
    const told = vi.fn()
    const first = c.commitNow('a')
    c.subscribe(told)
    expect(commit.mock.calls).toEqual([['a', { keepalive: true }]])
    expect(await c.commitAll()).toEqual(['failed'])
    expect(await first).toBe('failed')
    expect(told.mock.calls).toEqual([[undefined]])
    expect(onFailure.mock.calls).toEqual([[a]])
    expect(c.isPending('a')).toBe(false)
  },
)
