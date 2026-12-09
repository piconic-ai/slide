import { afterEach, expect, test, vi } from 'vitest'
import { deleteStickyNote } from './delete-client'
import { pendingDeletes } from './undo-store'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function page() {
  vi.useFakeTimers()
  const win = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  return { win, doc, fetch, store: pendingDeletes(deleteStickyNote) }
}

test.each(['pagehide', 'visibilitychange'])(
  'Given two bundled consumers, %s commits each waiting entry once with keepalive',
  async (event) => {
    const { win, doc, fetch, store } = page()
    vi.resetModules()
    expect(
      (await import('./undo-store')).pendingDeletes(deleteStickyNote),
    ).toBe(store)
    for (const id of ['a', 'b'])
      store.remove({ id, page: null, restore: vi.fn() })
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(fetch).not.toHaveBeenCalled()
    doc.visibilityState = 'hidden'
    const target = event === 'pagehide' ? win : doc
    target.dispatchEvent(new Event(event))
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/sticky-notes/a',
      '/api/sticky-notes/b',
    ])
    expect(fetch.mock.calls.every(([, init]) => init.keepalive)).toBe(true)
  },
)

test('Given a failed timed delete, subscribers observe restoration, failure and expiry', async () => {
  const { store, fetch } = page()
  fetch.mockRejectedValueOnce(new Error('offline'))
  const restore = vi.fn()
  const update = vi.fn()
  const unsubscribe = store.subscribe(update)
  store.remove({ id: 'a', page: 1, restore })
  await vi.advanceTimersByTimeAsync(4999)
  expect(fetch).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(restore).toHaveBeenCalledOnce()
  expect(store.failed()).toBe(true)
  update.mockClear()
  await vi.advanceTimersByTimeAsync(4000)
  expect(update).toHaveBeenCalledOnce()
  expect(store.failed()).toBe(false)
  unsubscribe()
  store.remove({ id: 'b', page: null, restore })
  expect(update).toHaveBeenCalledOnce()
})
