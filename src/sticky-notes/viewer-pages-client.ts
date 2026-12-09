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
) {
  let version = 0
  let disposed = false
  async function refresh() {
    if (disposed) return
    const request = ++version
    let value: string | undefined
    try {
      const response = await fetchNotes(endpoint, {
        credentials: 'same-origin',
      })
      if (response.ok)
        value = formatStickyPages(
          notePages(readViewerNotes(await response.json())),
        )
    } catch {
      // Signed-out readers and unavailable notes both have no tabs.
    }
    if (request !== version || viewer.dataset.stickyPages === value) return
    if (value === undefined) delete viewer.dataset.stickyPages
    else viewer.dataset.stickyPages = value
    viewer.dispatchEvent(new Event('viewer-sticky-pages-changed'))
  }
  viewer.addEventListener('sticky-note-saved', refresh)
  void refresh()
  return {
    refresh,
    dispose() {
      disposed = true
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
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  viewer.addEventListener('viewer-sticky-pages-changed', paint, options)
  viewer.addEventListener(
    'viewer-page-changed',
    () => {
      paint()
      requested.pageChanged()
    },
    options,
  )
  viewer.addEventListener(
    'sticky-note-open',
    (event) => {
      const page = event instanceof CustomEvent && event.detail?.page
      if (isStickyPage(page)) requested.request(page)
    },
    options,
  )
  paint()
  const watcher = watchStickyPages(viewer, endpoint)
  return () => {
    listeners.abort()
    requested.dispose()
    watcher.dispose()
  }
}
