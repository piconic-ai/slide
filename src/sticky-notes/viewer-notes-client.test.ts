import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { NoteTold } from './note-sheet-client'
import { deleteFixture } from './test-pending-delete'
import type { ViewerNote } from './viewer-list'
import { rememberNoted } from '../site/noted-slides-client'
import { putAway } from './notes-away-client'
import { watchPageInView, watchViewerNotes } from './viewer-notes-client'

vi.mock('../site/noted-slides-client')
vi.mock('./notes-away-client')
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('location', { href: 'https://slide.example/@owner/talk' })
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { visibilityState: 'visible' }),
  )
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

const noteOn = (page: number | null, id = String(page)): ViewerNote => ({
  id,
  page,
  marked: false,
  note: 'Memo',
  createdAt: 1,
})
const answer = (...pages: number[]) =>
  Response.json({ notes: pages.map((n) => ({ ...noteOn(n), kind: 'deck' })) })
const viewerOf = (dataset: DOMStringMap = {}) =>
  Object.assign(new EventTarget(), { dataset })

function watch(first: ViewerNote[], fetchNotes = vi.fn<typeof fetch>()) {
  const viewer = viewerOf()
  const { store } = deleteFixture()
  const gone = new Set<string>()
  store.subscribe((id) => id && gone.add(id))
  const seen: (number | null)[][] = []
  const ids: string[][] = []
  const stuck: (string | undefined)[] = []
  const told: (string | undefined)[] = []
  viewer.addEventListener('viewer-sticky-pages-changed', () =>
    told.push(viewer.dataset.stickyPages),
  )
  const watched = watchViewerNotes({
    viewer,
    endpoint: '/notes',
    first,
    deletes: {
      subscribe: store.subscribe,
      isRemoved: (id) => store.isPending(id) || gone.has(id),
    },
    show(notes, id) {
      stuck.push(id)
      seen.push(notes.map(({ page }) => page))
      ids.push(notes.map(({ id }) => id))
    },
    fetchNotes,
  })
  return { viewer, store, fetchNotes, seen, ids, stuck, told, watched }
}

test('F48-AC137, F48-AC121: Given the notes that came with the page, When it starts, Then they are shown without asking again, and the row of pages is told of them', () => {
  const { seen, told, fetchNotes } = watch([
    noteOn(null),
    noteOn(3),
    noteOn(12),
  ])
  expect(seen).toEqual([[null, 3, 12]])
  expect(told).toEqual(['3,12'])
  expect(fetchNotes).not.toHaveBeenCalled()
  expect(watch([]).told).toEqual([])
})

/** The browser had kept the page, and its reader is back on it. */
const comeBack = () =>
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
const keep = (viewer: EventTarget, note: ViewerNote, isStuck = true) =>
  viewer.dispatchEvent(
    new CustomEvent<NoteTold>('sticky-note-saved', {
      detail: { note, isStuck },
    }),
  )

test('F48-AC112: Given a page that its reader comes back to, When the service is asked, Then all it has are shown, and what cannot be read changes nothing', async () => {
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(answer(3, 4))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ notes: [{}] }))
    .mockRejectedValueOnce(new Error('offline'))
  const { seen, told } = watch([noteOn(3)], fetchNotes)
  for (let n = 1; n <= 4; n++) {
    comeBack()
    await vi.waitFor(() => expect(fetchNotes).toHaveBeenCalledTimes(n))
    await vi.advanceTimersByTimeAsync(0)
  }
  expect(fetchNotes).toHaveBeenLastCalledWith('/notes', {
    credentials: 'same-origin',
  })
  expect(seen).toEqual([[3], [3, 4]])
  expect(told).toEqual(['3', '3,4'])
})

test('F48-AC112: Given the same slides in two tabs, When one goes from one to the other, Then what was stuck there is here too, and nothing is asked as one leaves', async () => {
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => answer(3, 4))
  const { seen, watched, viewer } = watch([noteOn(3)], fetchNotes)
  // The menu that puts them away hears of it.
  const looked = vi.fn()
  viewer.addEventListener('viewer-notes-changed', looked)
  const show = (visibilityState: string) => {
    Object.assign(document, { visibilityState })
    document.dispatchEvent(new Event('visibilitychange'))
    return vi.advanceTimersByTimeAsync(0)
  }
  await show('hidden')
  expect(fetchNotes).not.toHaveBeenCalled()
  expect(looked).not.toHaveBeenCalled()
  await show('visible')
  expect(seen).toEqual([[3], [3, 4]])
  expect(looked).toHaveBeenCalledOnce()
  watched.dispose()
  await show('visible')
  expect(fetchNotes).toHaveBeenCalledOnce()
})

test('F48-AC112: Given two questions that are answered the wrong way round, When the older answer comes, Then the newer one stays, and nothing comes after the page is left', async () => {
  const older = Promise.withResolvers<Response>()
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce(answer(5))
    .mockReturnValueOnce(late.promise)
  const { seen, watched } = watch([], fetchNotes)
  comeBack()
  comeBack()
  await vi.advanceTimersByTimeAsync(0)
  older.resolve(answer(4))
  await vi.advanceTimersByTimeAsync(0)
  expect(seen).toEqual([[], [5]])
  comeBack()
  watched.dispose()
  late.resolve(answer(6))
  await vi.advanceTimersByTimeAsync(0)
  comeBack()
  expect(seen).toEqual([[], [5]])
  expect(fetchNotes).toHaveBeenCalledTimes(3)
})

test('F48-AC108, F48-AC117: Given notes, When one more is stuck, or one edited, and the page is told which, Then it stands in its place at once, without asking, and an answer that is on its way does not take it back', async () => {
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(late.promise)
    .mockRejectedValue(new TypeError('offline'))
  const { viewer, seen, watched } = watch([noteOn(2), noteOn(9)], fetchNotes)
  keep(viewer, noteOn(4))
  expect(seen.at(-1)).toEqual([2, 4, 9])
  expect(fetchNotes).not.toHaveBeenCalled()
  comeBack()
  keep(viewer, { ...noteOn(4), note: 'Other words' }, false)
  expect(seen.at(-1)).toEqual([2, 4, 9])
  expect(watched.find('4')?.note).toBe('Other words')
  late.resolve(answer(2, 9))
  await vi.advanceTimersByTimeAsync(0)
  expect(seen.at(-1)).toEqual([2, 4, 9])
})

test('F48-AC101, F48-AC117, F48-AC145: Given notes of one second on a page, When one more is stuck there, and one edited, Then the new one comes last, and is told of, and the other stays in its place', () => {
  const { viewer, ids, stuck, store, watched } = watch([
    noteOn(4, 'b'),
    noteOn(4, 'a'),
    noteOn(5),
  ])
  keep(viewer, noteOn(4, 'new'))
  keep(viewer, { ...noteOn(4, 'b'), note: 'Other words' }, false)
  expect(watched.find('b')?.note).toBe('Other words')
  expect(ids.slice(1)).toEqual([
    ['b', 'a', 'new', '5'],
    ['b', 'a', 'new', '5'],
  ])
  store.remove({ id: 'b', page: 4 })
  // One that turned out to be there was not stuck here.
  keep(viewer, noteOn(4, 'there'), false)
  expect(stuck).toEqual([undefined, 'new', undefined, undefined, undefined])
  // The page may have heard of one before it hears that it was stuck: an answer is lost.
  keep(viewer, noteOn(4, 'there'))
  expect(stuck.at(-1)).toBe('there')
})

test('F48-AC122: Given notes that are put away, When one more is stuck, Then all come out, but not when one is edited, and the menu hears how many there are', () => {
  const { viewer, store } = watch([noteOn(2)])
  const counts: number[] = []
  viewer.addEventListener('viewer-notes-changed', (event) =>
    counts.push((event as CustomEvent<number>).detail),
  )
  keep(viewer, { ...noteOn(2), note: 'Other words' }, false)
  // Another page had changed this one, and that came out as it was to be kept here.
  keep(viewer, noteOn(3), false)
  expect(putAway).not.toHaveBeenCalled()
  keep(viewer, noteOn(4))
  expect(putAway).toHaveBeenCalledExactlyOnceWith(false)
  store.remove({ id: '2', page: 2 })
  store.remove({ id: '4', page: 4 })
  expect(counts).toEqual([1, 2, 3, 2, 1])
})

test('F48-AC112: Given a page that asks for what was stuck elsewhere, When one more is stuck on it, Then both are shown', async () => {
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(answer(4, 9))
  const { viewer, seen } = watch([], fetchNotes)
  comeBack()
  keep(viewer, noteOn(4))
  expect(seen.at(-1)).toEqual([4])
  late.resolve(answer(9))
  await vi.advanceTimersByTimeAsync(0)
  expect(seen.at(-1)).toEqual([4, 9])
  expect(fetchNotes).toHaveBeenCalledTimes(2)
})

test('F48-AC117: Given notes that are being read again, When saving one tells that it is gone, Then the older answer does not bring it back', async () => {
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(answer(9))
  const { viewer, seen } = watch([noteOn(4), noteOn(9)], fetchNotes)
  comeBack()
  viewer.dispatchEvent(
    new CustomEvent('sticky-note-gone', { detail: { id: '4' } }),
  )
  late.resolve(answer(4, 9))
  await vi.advanceTimersByTimeAsync(0)
  expect(fetchNotes).toHaveBeenCalledTimes(2)
  expect(seen).toEqual([[4, 9], [9], [9]])
})

test('F48-AC117: Given a note that was deleted on another device, When saving it tells so, Then it is away here, too', () => {
  const { viewer, seen, watched } = watch([noteOn(4), noteOn(9)])
  const lose = (id: string) =>
    viewer.dispatchEvent(
      new CustomEvent('sticky-note-gone', { detail: { id } }),
    )
  lose('4')
  expect(seen.at(-1)).toEqual([9])
  expect(watched.find('4')).toBeUndefined()
  watched.dispose()
  lose('9')
  expect(seen).toHaveLength(2)
})

test('F48-AC120: Given a note, When its marker is drawn here, Then it is shown at once, and the others stay as they are', () => {
  const { watched } = watch([noteOn(2), noteOn(4)])
  watched.mark('4', true)
  expect(watched.find('4')).toEqual({ ...noteOn(4), marked: true })
  expect(watched.find('2')).toEqual(noteOn(2))
  expect(watched.find('9')).toBeUndefined()
})

test('F48-AC120: Given a marker that is drawn here, When the service answers, Then it holds over what was asked before it was saved, and no longer', async () => {
  const late = Promise.withResolvers<Response>()
  const fetchNotes = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(late.promise)
    // Another screen has taken it away since.
    .mockImplementation(async () => answer(2, 4))
  const { watched } = watch([noteOn(2), noteOn(4)], fetchNotes)
  const isMarked = () => watched.find('4')?.marked
  comeBack()
  watched.mark('4', true)
  watched.settleMark('4')
  watched.settleMark('2')
  late.resolve(answer(2, 4))
  await vi.advanceTimersByTimeAsync(0)
  expect(isMarked()).toBe(true)
  comeBack()
  await vi.advanceTimersByTimeAsync(0)
  expect(isMarked()).toBe(false)
})

test('F48-AC120: Given the notes are asked for again, When a marker is drawn before the answer, Then the answer does not take it away, and once the reader was elsewhere it is as the service has it', async () => {
  const late = Promise.withResolvers<Response>()
  const { watched } = watch(
    [noteOn(2)],
    vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(answer(2)),
  )
  comeBack()
  watched.mark('2', true)
  late.resolve(answer(2))
  await vi.advanceTimersByTimeAsync(0)
  expect(watched.find('2')?.marked).toBe(true)
  comeBack()
  await vi.advanceTimersByTimeAsync(0)
  expect(watched.find('2')?.marked).toBe(false)
})

test('F48-AC119: Given two notes, When one is deleted, brought back and deleted for good, Then it goes, returns and goes, and the last of a page takes its tab along', async () => {
  const { store, seen, told } = watch([noteOn(2), noteOn(4)])
  const entry = { id: '4', page: 4 }
  store.remove(entry)
  store.undo('4')
  store.remove(entry)
  await store.commitNow('4')
  expect(seen[1]).toEqual([2])
  expect(seen[2]).toEqual([2, 4])
  expect(seen.at(-1)).toEqual([2])
  expect(told).toEqual(['2,4', '2', '2,4', '2'])
})

test('F53-AC4, F53-AC11: Given one note, When it is deleted, Then the list that is gone back to is told that there are none left', () => {
  const { store } = watch([noteOn(2)])
  const here = 'https://slide.example/@owner/talk'
  expect(rememberNoted).toHaveBeenLastCalledWith(here, true)
  store.remove({ id: '2', page: 2 })
  expect(rememberNoted).toHaveBeenLastCalledWith(here, false)
})

test('Given a page that the browser kept, When its reader is back, Then the service is asked again, and not when it is shown first', async () => {
  const { fetchNotes, seen } = watch(
    [noteOn(2)],
    vi.fn<typeof fetch>().mockResolvedValue(answer(3)),
  )
  const show = (persisted: boolean) =>
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
  show(false)
  expect(fetchNotes).not.toHaveBeenCalled()
  show(true)
  await vi.advanceTimersByTimeAsync(0)
  expect(seen).toEqual([[2], [3]])
})

test('F48-AC8: Given a page that the browser kept, When its reader has signed out since, Then no notes are left on it', async () => {
  const { seen, told } = watch(
    [noteOn(2)],
    vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 401 })),
  )
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  await vi.advanceTimersByTimeAsync(0)
  expect(seen).toEqual([[2], []])
  expect(told).toEqual(['2', undefined])
})

test.each([
  ['the slides', '/@owner/talk', 1],
  ['a page of them', '/@owner/talk/3', 3],
])(
  'F48-AC104, F48-AC147: Given %s at their address, When they tell their page, and when they never do, Then the page in view is known, or all are taken for in view',
  (_, pathname, opened) => {
    vi.stubGlobal('location', { pathname })
    const viewer = viewerOf()
    const show = vi.fn()
    const stop = watchPageInView(viewer, opened, show)
    expect(show).toHaveBeenLastCalledWith({ page: opened, total: null })
    vi.advanceTimersByTime(4000)
    // The address still says which page it is, where it does.
    expect(show).toHaveBeenLastCalledWith({
      page: pathname.endsWith('3') ? 3 : null,
      total: null,
    })
    Object.assign(viewer.dataset, {
      currentSlide: '/@owner/talk/5',
      slideTotal: '9',
    })
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    expect(show).toHaveBeenLastCalledWith({ page: 5, total: 9 })
    show.mockClear()
    // The notes stay where their reader scrolled them to.
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    expect(show).not.toHaveBeenCalled()
    stop()
    viewer.dispatchEvent(new Event('viewer-page-changed'))
    vi.runAllTimers()
    expect(show).not.toHaveBeenCalled()
  },
)
