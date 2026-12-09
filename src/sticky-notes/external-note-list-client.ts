import type { pendingDeletes } from './undo-store'
import type { ViewerNote } from './viewer-list'

export function createExternalNoteList(
  storeForPage: () => Pick<
    ReturnType<typeof pendingDeletes>,
    'subscribe' | 'isPending'
  >,
  viewer: () => HTMLElement | undefined | null,
  setNotes: (notes: ViewerNote[]) => void,
  editing: () => ViewerNote | null,
  setEditing: (value: null) => void,
  refresh: () => void,
) {
  let loaded: ViewerNote[] = []
  function publish() {
    const store = storeForPage()
    const visible = loaded.filter((note) => !store.isPending(note.id))
    setNotes(visible)
    const deck = viewer()
    if (
      deck &&
      deck.hasAttribute('data-external-has-note') !== visible.length > 0
    ) {
      deck.toggleAttribute('data-external-has-note', visible.length > 0)
      deck.dispatchEvent(new Event('viewer-sticky-pages-changed'))
    }
    const editor = editing()
    if (editor && store.isPending(editor.id)) setEditing(null)
  }
  return {
    replace(notes: ViewerNote[]) {
      loaded = notes
      publish()
    },
    change(id: string, patch?: Partial<Pick<ViewerNote, 'color' | 'note'>>) {
      loaded = loaded.flatMap((row) =>
        row.id !== id ? [row] : patch ? [{ ...row, ...patch }] : [],
      )
      publish()
    },
    connect() {
      return storeForPage().subscribe((committedId) => {
        if (committedId) {
          loaded = loaded.filter((note) => note.id !== committedId)
          refresh()
        }
        publish()
      })
    },
  }
}

export function watchExternalNoteMarker(
  deck: HTMLElement,
  setHasNote: (value: boolean) => void,
) {
  const paint = () => setHasNote(deck.hasAttribute('data-external-has-note'))
  deck.addEventListener('viewer-sticky-pages-changed', paint)
  paint()
  return () => deck.removeEventListener('viewer-sticky-pages-changed', paint)
}
