import { readingPageCount } from '../share/reading-geometry'
import { rememberNoted } from '../site/noted-slides-client'
import { putAway } from './notes-away-client'
import type { InView } from './notes-in-view'
import { formatStickyPages, notePages } from './sticky-page-data'
import type { NoteTold } from './note-sheet-client'
import type { pendingDeletes } from './undo-store'
import { byPage, readViewerNotes, type ViewerNote } from './viewer-list'
import { addressPage, reportedPage, viewerNotesUrl } from './viewer-note'

type Viewer = EventTarget & { dataset: DOMStringMap }
/** Which notes are being deleted on this page, or were. */
export type NoteDeletes = Pick<
  ReturnType<typeof pendingDeletes>,
  'subscribe' | 'isRemoved' | 'remove'
>

/**
 * Keeps the notes of a reader on some slides as the service has them: those that
 * came with the page, and then whatever a part of the page saves or deletes. The row
 * of the pages is told which of them have one (`data-sticky-pages`).
 */
export function watchViewerNotes({
  viewer,
  endpoint,
  externalKey,
  first,
  deletes,
  show,
  fetchNotes = fetch,
}: {
  viewer: Viewer
  endpoint: string
  externalKey?: string | undefined
  first: readonly ViewerNote[]
  deletes: Pick<NoteDeletes, 'subscribe' | 'isRemoved'>
  /** With the ID of the one that was stuck just now, if that is what is new. */
  show: (notes: ViewerNote[], stuck?: string) => void
  fetchNotes?: typeof fetch
}) {
  let notes = first
  let version = 0
  /** The last request that is over, whatever came of it. */
  let answered = 0
  // The markers that were chosen here. They hold over what the service answers to a
  // request from before it had them, which is none later than `asked`.
  const marks = new Map<string, { marked: boolean; asked: number }>()
  const current = () =>
    notes.map((note) => ({
      ...note,
      marked: marks.get(note.id)?.marked ?? note.marked,
    }))
  function publish(stuck?: string) {
    const left = current().filter((note) => !deletes.isRemoved(note.id))
    const pages = formatStickyPages(notePages(left))
    if (viewer.dataset.stickyPages !== pages) {
      if (pages === undefined) delete viewer.dataset.stickyPages
      else viewer.dataset.stickyPages = pages
      viewer.dispatchEvent(new Event('viewer-sticky-pages-changed'))
    }
    viewer.dispatchEvent(
      new CustomEvent('viewer-notes-changed', { detail: left.length }),
    )
    // For the list that led here, and that its reader goes back to (F53-AC11).
    rememberNoted(location.href, left.length > 0)
    show(left, stuck)
  }
  /** The service has other notes by now, as far as is known here. */
  function become(next: readonly ViewerNote[], stuck?: string) {
    // An answer that is on its way may not know of it, but of others: it is asked anew.
    const isAsking = answered < version
    version++
    answered = version
    notes = next
    publish(stuck)
    if (isAsking) void refresh()
  }
  /** Shows what was kept just now, or was found to be there. */
  function saved(event: Event) {
    const { note: kept, isKept } = (event as CustomEvent<NoteTold>).detail
    // Its memo was written, and not its marker, which may be on its way too.
    const known = current().find(({ id }) => id === kept.id)
    const { marked } = known ?? kept
    const told = { ...kept, marked }
    const isStuck = isKept && !known
    // One that is stuck is to be seen (F48-AC122).
    if (isStuck) putAway(false)
    // One that is changed stays where it is, also among others of the same second.
    become(
      known
        ? notes.map((note) => (note.id === kept.id ? told : note))
        : [...notes, told].sort(byPage),
      isStuck ? kept.id : undefined,
    )
  }
  /** One was deleted on another device: saving it has told. */
  function lost(event: Event) {
    const { id } = (event as CustomEvent<{ id: string }>).detail
    become(notes.filter((note) => note.id !== id))
  }
  async function refresh() {
    const request = ++version
    try {
      const response = await fetchNotes(viewerNotesUrl(endpoint, externalKey), {
        credentials: 'same-origin',
      })
      // Signed out since: they are for nobody who is here now.
      const isGone = response.status === 401
      if (!response.ok && !isGone) return
      const loaded = isGone
        ? []
        : readViewerNotes(await response.json(), externalKey !== undefined)
      if (request !== version) return
      notes = loaded
      for (const [id, { asked }] of marks) if (request > asked) marks.delete(id)
      publish()
    } catch {
      // What is shown stays.
    } finally {
      answered = Math.max(answered, request)
    }
  }
  // Another page may have changed them since the browser kept this one.
  const back = ({ persisted }: PageTransitionEvent) => {
    if (!persisted) return
    marks.clear()
    void refresh()
  }
  // One goes from tab to tab, and sticks notes in each.
  const seen = () => {
    if (document.visibilityState === 'visible') void refresh()
  }
  const unsubscribe = deletes.subscribe(() => publish())
  viewer.addEventListener('sticky-note-saved', saved)
  viewer.addEventListener('sticky-note-gone', lost)
  window.addEventListener('pageshow', back)
  document.addEventListener('visibilitychange', seen)
  publish()
  return {
    find: (id: string) => current().find((note) => note.id === id),
    /** Shows a note with its marker, or without: the reader changed it here. */
    mark(id: string, marked: boolean) {
      marks.set(id, { marked, asked: Infinity })
      publish()
    },
    /** The service has the marker of a note as it is shown. */
    settleMark(id: string) {
      const mark = marks.get(id)
      if (mark) mark.asked = version
    },
    dispose() {
      version++
      unsubscribe()
      viewer.removeEventListener('sticky-note-saved', saved)
      viewer.removeEventListener('sticky-note-gone', lost)
      window.removeEventListener('pageshow', back)
      document.removeEventListener('visibilitychange', seen)
    },
  }
}

/** How long slides have to tell their page before it counts as not known. */
const UNTOLD_MS = 4000

/** Tells which page is in view: the one the slides opened on until they tell it. */
export function watchPageInView(
  viewer: Viewer,
  opened: number | null,
  show: (view: InView) => void,
) {
  let untold = opened
  let last: InView | null = null
  const read = () => {
    const page =
      reportedPage(viewer.dataset.currentSlide) ??
      addressPage(location.pathname) ??
      untold
    const total = readingPageCount(viewer.dataset.slideTotal)
    // Nothing moves for being told the same again.
    if (last && page === last.page && total === last.total) return
    last = { page, total }
    show(last)
  }
  const timer = window.setTimeout(() => {
    untold = null
    read()
  }, UNTOLD_MS)
  viewer.addEventListener('viewer-page-changed', read)
  read()
  return () => {
    window.clearTimeout(timer)
    viewer.removeEventListener('viewer-page-changed', read)
  }
}
