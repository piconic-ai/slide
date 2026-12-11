import type { pendingDeletes } from './undo-store'
import { readViewerNotes, type ViewerNote } from './viewer-list'
import { viewerNotesUrl } from './viewer-note'

export function watchExternalNoteMarker({
  viewer,
  endpoint,
  key,
  deletes,
  setHasNote,
  fetchNotes = fetch,
}: {
  viewer: EventTarget
  endpoint: string
  key: string
  deletes: Pick<ReturnType<typeof pendingDeletes>, 'subscribe' | 'isPending'>
  setHasNote: (value: boolean) => void
  fetchNotes?: typeof fetch
}) {
  let notes: ViewerNote[] = []
  let version = 0
  function publish() {
    setHasNote(notes.some((note) => !deletes.isPending(note.id)))
  }
  async function refresh() {
    const request = ++version
    let loaded: ViewerNote[] | undefined
    try {
      const response = await fetchNotes(viewerNotesUrl(endpoint, key), {
        credentials: 'same-origin',
      })
      if (response.ok) loaded = readViewerNotes(await response.json(), true)
    } catch {
      // A failed refresh keeps what was last known; before any load, no note.
    }
    if (request !== version || !loaded) return
    notes = loaded
    publish()
  }
  const unsubscribe = deletes.subscribe((committedId) => {
    if (committedId) {
      notes = notes.filter((note) => note.id !== committedId)
      void refresh()
    }
    publish()
  })
  viewer.addEventListener('sticky-note-saved', refresh)
  void refresh()
  return () => {
    version++
    unsubscribe()
    viewer.removeEventListener('sticky-note-saved', refresh)
  }
}
