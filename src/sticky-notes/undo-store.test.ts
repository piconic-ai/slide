import { say } from './note-said-client'
import { createUndoToast } from './undo-toast-client'
import { afterEach, expect, test, vi } from 'vitest'
import { deleteStickyNote } from './delete-client'
import { pendingDeletes, watchRemoval } from './undo-store'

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
    for (const id of ['a', 'b']) store.remove({ id, page: null })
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
  const update = vi.fn()
  const unsubscribe = store.subscribe(update)
  store.remove({ id: 'a', page: 1 })
  expect(store.isRemoved('a')).toBe(true)
  await vi.advanceTimersByTimeAsync(4999)
  expect(fetch).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(store.isRemoved('a')).toBe(false)
  expect(store.failed()).toBe(true)
  update.mockClear()
  await vi.advanceTimersByTimeAsync(4000)
  expect(update).toHaveBeenCalledOnce()
  expect(store.failed()).toBe(false)
  unsubscribe()
  store.remove({ id: 'b', page: null })
  expect(update).toHaveBeenCalledOnce()
})

test('Given two pending notes in fullscreen, when undoing the newest then failing twice, then the toast shows the previous note and expires four seconds after the last failure', async () => {
  const { store, doc, fetch } = page()
  Object.assign(doc, { fullscreenElement: {} })
  let shown = false
  const element = {
    popover: '',
    matches: () => shown,
    showPopover: vi.fn(() => {
      shown = true
    }),
    removeAttribute: vi.fn(() => {
      shown = false
    }),
  }
  const id = vi.fn()
  const failed = vi.fn()
  const said = vi.fn()
  const toast = createUndoToast(
    () => store,
    () => element as unknown as HTMLElement,
    { id, failed, said },
  )
  store.remove({ id: 'a', page: null })
  toast.connect()
  store.remove({ id: 'b', page: null })
  expect(id).toHaveBeenLastCalledWith('b')
  expect(element.popover).toBe('manual')
  expect(element.showPopover).toHaveBeenCalledOnce()
  toast.undo('b')
  expect(id).toHaveBeenLastCalledWith('a')
  expect(store.isRemoved('b')).toBe(false)
  Object.assign(doc, { fullscreenElement: null })
  doc.dispatchEvent(new Event('fullscreenchange'))
  expect(shown).toBe(false)
  fetch.mockRejectedValue(Error('offline'))
  await store.commitNow('a')
  expect(id).toHaveBeenLastCalledWith('')
  expect(failed).toHaveBeenLastCalledWith(true)
  Object.assign(doc, { fullscreenElement: {} })
  doc.dispatchEvent(new Event('fullscreenchange'))
  expect(shown).toBe(true)
  await vi.advanceTimersByTimeAsync(2000)
  store.remove({ id: 'c', page: null })
  await store.commitNow('c')
  await vi.advanceTimersByTimeAsync(3999)
  expect(failed).toHaveBeenLastCalledWith(true)
  await vi.advanceTimersByTimeAsync(1)
  expect(failed).toHaveBeenLastCalledWith(false)
  expect(shown).toBe(false)
  // So does what came of a marker or a copy (F48-AC146).
  say('changeError')
  expect(said).toHaveBeenLastCalledWith('changeError')
  expect(shown).toBe(true)
  await vi.advanceTimersByTimeAsync(4000)
  expect(said).toHaveBeenLastCalledWith(null)
  expect(shown).toBe(false)
  toast.disconnect()
  say('copied')
  expect(said).toHaveBeenLastCalledWith(null)
  store.remove({ id: 'd', page: null })
  doc.dispatchEvent(new Event('fullscreenchange'))
  expect(shown).toBe(false)
  expect(id).toHaveBeenLastCalledWith('')
})

test('Given no browser, when connecting and cleaning up a toast, then it never accesses the page store', () => {
  const store = vi.fn()
  const toast = createUndoToast(store, () => undefined, {
    id: vi.fn(),
    failed: vi.fn(),
    said: vi.fn(),
  })
  toast.connect()
  toast.disconnect()
  expect(store).not.toHaveBeenCalled()
})

test('F54-AC14: Given a note that was deleted a moment ago, When another page of the document shows it, Then it is away there too, comes back with “Undo”, and once deleted stays away', async () => {
  const { store } = page()
  const entry = { id: 'a', page: null }
  store.remove(entry)
  const show = vi.fn()
  const unwatch = watchRemoval(store, 'a', show)
  const other = vi.fn()
  watchRemoval(store, 'b', other)
  expect(show.mock.calls).toEqual([[true]])
  store.undo('a')
  expect(show.mock.calls).toEqual([[true], [false]])
  store.remove(entry)
  await vi.advanceTimersByTimeAsync(5000)
  expect(show.mock.calls).toEqual([[true], [false], [true]])
  unwatch()
  // As the service had it when it was asked for the next page.
  const late = vi.fn()
  watchRemoval(store, 'a', late)
  expect(late.mock.calls).toEqual([[true]])
  expect(other).not.toHaveBeenCalled()
})
