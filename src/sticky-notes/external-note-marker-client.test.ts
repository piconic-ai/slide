import { expect, it, vi } from 'vitest'
import { watchExternalNoteMarker } from './external-note-marker-client'
import { deleteFixture } from './test-pending-delete'

function notes(...ids: string[]) {
  return Response.json({
    notes: ids.map((id) => ({
      id,
      kind: 'external',
      note: '',
      color: 'red',
      createdAt: 1,
    })),
  })
}

function watch(fetchNotes: typeof fetch) {
  const viewer = new EventTarget()
  const { store } = deleteFixture()
  const paint = vi.fn()
  const dispose = watchExternalNoteMarker({
    viewer,
    endpoint: '/notes',
    key: 'example.org/talk',
    deletes: store,
    setHasNote: paint,
    fetchNotes,
  })
  const saved = () => viewer.dispatchEvent(new Event('sticky-note-saved'))
  return { store, paint, dispose, saved }
}

it('Given a marked slide, when a save refresh finds no notes, then the icon clears', async () => {
  const fetchNotes = vi
    .fn()
    .mockResolvedValueOnce(notes('a'))
    .mockResolvedValueOnce(notes())
  const { paint, saved, dispose } = watch(fetchNotes)
  await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
  expect(fetchNotes).toHaveBeenCalledWith('/notes?key=example.org%2Ftalk', {
    credentials: 'same-origin',
  })
  saved()
  await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(false))
  dispose()
})

it.each([
  ['an unsuccessful response', () => new Response(null, { status: 503 })],
  ['a network failure', () => Promise.reject(new Error('offline'))],
] as const)(
  'Given a marked slide, when a save refresh returns %s, then the icon stays filled',
  async (_, response) => {
    const fetchNotes = vi
      .fn()
      .mockResolvedValueOnce(notes('a'))
      .mockImplementationOnce(response)
    const { paint, saved, dispose } = watch(fetchNotes)
    await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
    saved()
    await vi.waitFor(() => expect(fetchNotes).toHaveBeenCalledTimes(2))
    await Promise.resolve()
    expect(paint).not.toHaveBeenCalledWith(false)
    dispose()
  },
)

it('Given a pending deletion, when notes refresh, then the icon stays off until undo and clears again on commit', async () => {
  const refreshed = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn()
    .mockResolvedValueOnce(notes('a'))
    .mockResolvedValueOnce(notes('a'))
    .mockReturnValueOnce(refreshed.promise)
  const { store, paint, saved, dispose } = watch(fetchNotes)
  await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
  const entry = { id: 'a', page: null, restore: vi.fn() }
  store.remove(entry)
  expect(paint).toHaveBeenLastCalledWith(false)
  paint.mockClear()
  saved()
  await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(false))
  store.undo('a')
  expect(paint).toHaveBeenLastCalledWith(true)
  store.remove(entry)
  await store.commitNow('a')
  expect(paint).toHaveBeenLastCalledWith(false)
  refreshed.resolve(notes('b'))
  await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
  dispose()
})

it('Given overlapping refreshes, when an older response arrives or the watcher is disposed, then neither can publish', async () => {
  const older = Promise.withResolvers<Response>()
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn()
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(notes('a'))
    .mockReturnValueOnce(late.promise)
  const { store, paint, saved, dispose } = watch(fetchNotes)
  saved()
  await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
  older.resolve(notes())
  await new Promise<void>((resolve) => setImmediate(resolve))
  saved()
  dispose()
  store.remove({ id: 'a', page: null, restore: vi.fn() })
  saved()
  late.resolve(notes())
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(paint.mock.calls).toEqual([[true]])
  expect(fetchNotes).toHaveBeenCalledTimes(3)
})
