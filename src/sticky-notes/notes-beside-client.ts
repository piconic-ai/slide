import { framePageNavigation } from '../share/frame-page-navigation-client'
import { moveSlides } from '../share/slide-room-client'
import type { Lang } from '../site/i18n'
import { buildCopyText } from './copy-text'
import { createNoteActions, type NoteSaid } from './note-actions-client'
import { pageOfNote, type InView } from './notes-in-view'
import type { ViewerNote } from './viewer-list'
import {
  watchPageInView,
  watchViewerNotes,
  type NoteDeletes,
} from './viewer-notes-client'

/** What the page of some slides says of the notes on them. */
export type NotesOf = Readonly<{
  lang: Lang
  title: string
  /** The share path of the slides; null for slides that turn their own pages. */
  slide: string | null
  /** The page they open on. */
  page: number | null
  first: readonly ViewerNote[]
  endpoint: string
  externalKey?: string | undefined
}>

/**
 * What is asked of the notes beside the slides: the one that is on a page, which is one
 * at most until the storage takes more (#1670), or one as it is by now.
 */
export type NoteAsked = ({ page: number | null } | { id: string }) & {
  note?: ViewerNote | undefined
}

/**
 * Keeps the notes beside the slides in step with what the reader does on the page:
 * which notes there are, and which page is in view.
 */
export function connectNotes(
  list: HTMLElement,
  { lang, title, slide, page, ...notes }: NotesOf,
  deletes: NoteDeletes,
  show: {
    notes: (notes: ViewerNote[]) => void
    view: (view: InView) => void
    /** Whether the card of the last page lies over the slides. */
    card: (isOpen: boolean) => void
    /** Whether one writes on the sheet. */
    writing: (isWriting: boolean) => void
    /** What the note with the ID says of itself; null for none. */
    said: (said: { id: string; what: NoteSaid } | null) => void
  },
) {
  const viewer = list.closest<HTMLElement>('.viewer')
  if (!viewer) return null
  // Also when it opens, and when the window gets another size.
  const observer = new ResizeObserver(() => bringIntoView(list, true))
  observer.observe(list)
  const readCard = () => show.card(viewer.hasAttribute('data-end-card-open'))
  viewer.addEventListener('viewer-end-card-changed', readCard)
  readCard()
  const watched = watchViewerNotes({
    ...notes,
    viewer,
    deletes,
    show: show.notes,
  })
  const edit = (note: ViewerNote) =>
    viewer.dispatchEvent(new CustomEvent('sticky-note-edit', { detail: note }))
  // The sheet asks whether a page has a note already, and the card what is written on
  // its own by now (NoteAsked).
  const answer = (event: Event) => {
    const { detail } = event as CustomEvent<NoteAsked>
    detail.note =
      'id' in detail ? watched.find(detail.id) : watched.on(detail.page)
  }
  viewer.addEventListener('sticky-note-ask', answer)
  const readWriting = () =>
    show.writing(
      list.closest('.slide-page')?.hasAttribute('data-writing') ?? false,
    )
  viewer.addEventListener('viewer-writing-changed', readWriting)
  let total: number | null = null
  let saying: number | undefined
  const { act, leave } = createNoteActions({
    find: watched.find,
    showMark: watched.mark,
    settleMark: watched.settleMark,
    edit,
    remove({ id, page }) {
      // Whatever shows it hears of it, and of its coming back.
      deletes.remove({ id, page })
      // Its button had the focus, and went with it.
      viewer.querySelector<HTMLElement>('.sticky-trigger')?.focus()
    },
    quote(note) {
      const page = pageOfNote(note, total)
      const path = (slide ?? '') + (page === null ? '' : '/' + page)
      const url = notes.externalKey ?? location.origin + path
      return buildCopyText({ lang, title, memo: note.note, page, url })
    },
    say(id, what) {
      window.clearTimeout(saying)
      show.said(what && { id, what })
      if (what) saying = window.setTimeout(() => show.said(null), 5000)
    },
  })
  window.addEventListener('pagehide', leave)
  const stops = [
    () => observer.disconnect(),
    () => viewer.removeEventListener('viewer-end-card-changed', readCard),
    () => viewer.removeEventListener('sticky-note-ask', answer),
    () => viewer.removeEventListener('viewer-writing-changed', readWriting),
    () => window.removeEventListener('pagehide', leave),
    () => window.clearTimeout(saying),
    watched.dispose,
  ]
  const frame = viewer.querySelector<HTMLIFrameElement>(
    'iframe#deck[data-share]',
  )
  const navigation = slide !== null && frame ? framePageNavigation(frame) : null
  if (navigation)
    stops.push(
      watchPageInView(viewer, page, (view) => {
        total = view.total
        show.view(view)
      }),
      navigation.dispose,
    )
  return {
    act,
    go: (page: number) => navigation?.open(page, true),
    dispose() {
      for (const stop of stops) stop()
    },
  }
}

/** What is left free over and under the notes that are brought to where they are seen. */
const EDGE = 12

/** Gives the notes their place on the disc of the reader, or takes it back (F48-AC112). */
export function showPlace(list: HTMLElement, isOut: boolean) {
  const page = list.closest('.slide-page')
  if (page && page.hasAttribute('data-notes') !== isOut)
    moveSlides(
      page,
      () => page.toggleAttribute('data-notes', isOut),
      isOut ? list : null,
    )
}

/**
 * Scrolls the notes, and nothing else, so that those of the page in view are seen:
 * all of them where there is room, or else from the first on (F48-AC114). They move
 * there once the page turns, and are there at once where all of it changes.
 */
export function bringIntoView(list: HTMLElement, isAtOnce: boolean) {
  const here = list.querySelectorAll<HTMLElement>('[data-here="page"]')
  const [first, last] = [here[0], here[here.length - 1]]
  if (!first || !last || list.scrollHeight <= list.clientHeight) return
  const from = first.offsetTop - EDGE
  const to = last.offsetTop + last.offsetHeight + EDGE - list.clientHeight
  const top = Math.min(from, Math.max(list.scrollTop, to))
  const still =
    isAtOnce || matchMedia('(prefers-reduced-motion: reduce)').matches
  list.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
}
