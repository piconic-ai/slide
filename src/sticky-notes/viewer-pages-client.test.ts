import { deleteFixture } from './test-pending-delete'
import { expect, it, vi } from 'vitest'
import { connectStickyPages, watchStickyPages } from './viewer-pages-client'

function view(stickyPages?: string) {
  const dataset: DOMStringMap = {}
  if (stickyPages) dataset.stickyPages = stickyPages
  const viewer = Object.assign(new EventTarget(), { dataset })
  const changed = vi.fn(() => dataset.stickyPages)
  viewer.addEventListener('viewer-sticky-pages-changed', changed)
  return { viewer, changed }
}
function notes(...pages: (number | null)[]) {
  return Response.json({
    notes: pages.map((page, i) => ({
      id: String(i),
      kind: 'deck',
      page,
      color: 'red',
      note: '',
      createdAt: 1,
    })),
  })
}
it('publishes initial pages, skips unchanged pages, and refreshes after save', async () => {
  const { viewer, changed } = view()
  const fetchNotes = vi
    .fn()
    .mockResolvedValueOnce(notes(12, null, 3))
    .mockResolvedValueOnce(notes(3, 12))
    .mockResolvedValueOnce(notes(18))
  const watcher = watchStickyPages(viewer, '/notes', fetchNotes)
  await vi.waitFor(() => expect(changed).toHaveReturnedWith('3,12'))
  expect(fetchNotes).toHaveBeenCalledWith('/notes', {
    credentials: 'same-origin',
  })
  await watcher.refresh()
  expect(changed).toHaveBeenCalledOnce()
  viewer.dispatchEvent(new Event('sticky-note-saved'))
  await vi.waitFor(() => expect(changed).toHaveReturnedWith('18'))
  expect(changed).toHaveBeenCalledTimes(2)
})
it.each([
  ['401', () => new Response(null, { status: 401 })],
  ['503', () => new Response(null, { status: 503 })],
  ['invalid JSON', () => new Response('{')],
  ['invalid shape', () => Response.json({ notes: [{}] })],
  [
    'network failure',
    () => {
      throw new Error('offline')
    },
  ],
  ['empty list', () => notes()],
] as const)('clears old pages on %s', async (_, response) => {
  const { viewer, changed } = view('4')
  watchStickyPages(viewer, '/notes', async () => response())
  await vi.waitFor(() => expect(changed).toHaveReturnedWith(undefined))
  expect(viewer.dataset).not.toHaveProperty('stickyPages')
})
it('ignores older responses and stops fetching or publishing after disposal', async () => {
  const { viewer, changed } = view()
  const older = Promise.withResolvers<Response>()
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn()
    .mockResolvedValueOnce(notes(1))
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(notes(3))
    .mockReturnValueOnce(late.promise)
  const watcher = watchStickyPages(viewer, '/notes', fetchNotes)
  await vi.waitFor(() => expect(changed).toHaveReturnedWith('1'))
  const first = watcher.refresh()
  await watcher.refresh()
  older.resolve(notes(2))
  await first
  const last = watcher.refresh()
  watcher.dispose()
  viewer.dispatchEvent(new Event('sticky-note-saved'))
  await watcher.refresh()
  late.resolve(notes(4))
  await last
  expect(changed.mock.results.map((r) => r.value)).toEqual(['1', '3'])
  expect(fetchNotes).toHaveBeenCalledTimes(4)
})

it('F48-AC65: paints the reported page on navigation and note changes even without a total', async () => {
  const { viewer } = view()
  const paint = vi.fn()
  viewer.dataset.currentSlide = '/@alice/talk/3'
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(notes(3)).mockResolvedValueOnce(notes(4)),
  )
  const disconnect = connectStickyPages(viewer, '/notes', paint, vi.fn())
  try {
    expect(paint).toHaveBeenLastCalledWith(false)
    await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
    viewer.dataset.currentSlide = '/@alice/talk/4'
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    expect(paint).toHaveBeenLastCalledWith(false)
    viewer.dispatchEvent(new Event('sticky-note-saved'))
    await vi.waitFor(() => expect(paint).toHaveBeenLastCalledWith(true))
  } finally {
    disconnect()
    vi.unstubAllGlobals()
  }
  paint.mockClear()
  viewer.dispatchEvent(new Event('viewer-page-changed'))
  viewer.dispatchEvent(new Event('viewer-sticky-pages-changed'))
  expect(paint).not.toHaveBeenCalled()
})

it('F48-AC63: a tab request opens on the matching frame report and disconnect removes the listeners', () => {
  const { viewer } = view()
  const open = vi.fn()
  const request = () =>
    viewer.dispatchEvent(
      new CustomEvent('sticky-note-open', { detail: { page: 12 } }),
    )
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(notes(12)))
  const disconnect = connectStickyPages(viewer, '/notes', vi.fn(), open)
  try {
    request()
    viewer.dataset.currentSlide = '/@alice/talk/3'
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    expect(open).not.toHaveBeenCalled()
    viewer.dataset.currentSlide = '/@alice/talk/12'
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    expect(open).toHaveBeenCalledOnce()
  } finally {
    disconnect()
    vi.unstubAllGlobals()
  }
  request()
  expect(open).toHaveBeenCalledOnce()
})

it('filters pending ids immediately, restores them on undo and drops committed ids from cached pages', async () => {
  const { viewer, changed } = view()
  const { store } = deleteFixture()
  const watcher = watchStickyPages(
    viewer,
    '/notes',
    vi.fn().mockResolvedValueOnce(notes(2, 4)).mockResolvedValueOnce(notes(4)),
    store,
  )
  await vi.waitFor(() => expect(changed).toHaveReturnedWith('2,4'))
  const entry = { id: '0', page: 2, restore: vi.fn() }
  store.remove(entry)
  expect(viewer.dataset.stickyPages).toBe('4')
  store.undo('0')
  expect(viewer.dataset.stickyPages).toBe('2,4')
  store.remove(entry)
  await store.commitNow('0')
  expect(changed.mock.results.map((r) => r.value)).toEqual([
    '2,4',
    '4',
    '2,4',
    '4',
  ])
  watcher.dispose()
})
