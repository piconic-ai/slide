import { readViewerNotes } from './viewer-list'
import { notePages, formatStickyPages } from './sticky-page-data'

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
