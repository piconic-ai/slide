import { createOpenAtPage } from './viewer-note-controller'
import { reportedPage } from './viewer-note'
import { isStickyPage } from './note-rules'
import { readViewerNotes } from './viewer-list'
import {
  notePages,
  formatStickyPages,
  hasNoteOn,
  parseStickyPages,
} from './sticky-page-data'

export function watchStickyPages(
  viewer: EventTarget & { dataset: DOMStringMap },
  endpoint: string,
  fetchNotes = fetch,
  deletes?: Pick<
    ReturnType<typeof import('./pending-delete').createPendingDeletes>,
    'subscribe' | 'isPending'
  >,
) {
  let version = 0
  let disposed = false
  let notes: ReturnType<typeof readViewerNotes> = []
  function publish() {
    const value = formatStickyPages(
      notePages(notes.filter((note) => !deletes?.isPending(note.id))),
    )
    if (viewer.dataset.stickyPages === value) return
    if (value === undefined) delete viewer.dataset.stickyPages
    else viewer.dataset.stickyPages = value
    viewer.dispatchEvent(new Event('viewer-sticky-pages-changed'))
  }
  const unsubscribe = deletes?.subscribe((committedId) => {
    if (committedId) {
      notes = notes.filter((note) => note.id !== committedId)
      void refresh()
    }
    publish()
  })
  async function refresh() {
    if (disposed) return
    const request = ++version
    let loaded: typeof notes = []
    try {
      const response = await fetchNotes(endpoint, {
        credentials: 'same-origin',
      })
      if (response.ok) loaded = readViewerNotes(await response.json())
    } catch {
      // Signed-out readers and unavailable notes both have no tabs.
    }
    if (request !== version) return
    notes = loaded
    publish()
  }
  viewer.addEventListener('sticky-note-saved', refresh)
  void refresh()
  return {
    refresh,
    dispose() {
      disposed = true
      unsubscribe?.()
      version++
      viewer.removeEventListener('sticky-note-saved', refresh)
    },
  }
}

export function connectStickyPages(
  viewer: EventTarget & { dataset: DOMStringMap },
  endpoint: string,
  setHasNote: (value: boolean) => void,
  open: () => void,
  deletes?: Parameters<typeof watchStickyPages>[3],
) {
  const currentPage = () => reportedPage(viewer.dataset.currentSlide)
  const paint = () =>
    setHasNote(
      hasNoteOn(parseStickyPages(viewer.dataset.stickyPages), currentPage()),
    )
  const requested = createOpenAtPage({
    currentPage,
    open,
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (timer: number) => window.clearTimeout(timer),
  })
  function pageChanged() {
    paint()
    requested.pageChanged()
  }
  function openRequested(event: Event) {
    const page = event instanceof CustomEvent && event.detail?.page
    if (isStickyPage(page)) requested.request(page)
  }
  viewer.addEventListener('viewer-sticky-pages-changed', paint)
  viewer.addEventListener('viewer-page-changed', pageChanged)
  viewer.addEventListener('sticky-note-open', openRequested)
  paint()
  const watcher = watchStickyPages(viewer, endpoint, fetch, deletes)
  return () => {
    viewer.removeEventListener('viewer-sticky-pages-changed', paint)
    viewer.removeEventListener('viewer-page-changed', pageChanged)
    viewer.removeEventListener('sticky-note-open', openRequested)
    requested.dispose()
    watcher.dispose()
  }
}
