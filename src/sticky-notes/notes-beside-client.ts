import { framePageNavigation } from '../share/frame-page-navigation-client'
import { moveSlides } from '../share/slide-room-client'
import type { Lang } from '../site/i18n'
import { buildCopyText } from './copy-text'
import { heldSlides, movePage, type Change } from './held-slides-client'
import { createNoteActions } from './note-actions-client'
import { say } from './note-said-client'
import { pageOfNote, scrolledTo, type InView } from './notes-in-view'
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
 * What the sheet asks the notes beside the slides: the one that is on a page. There is
 * one at most until the storage takes more (#1670).
 */
export type NoteAsked = { page: number | null; note?: ViewerNote | undefined }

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
    /** Which one was stuck just now. */
    stuck: (id: string) => void
    /** Whether one writes on the sheet. */
    writing: (isWriting: boolean) => void
  },
) {
  const viewer = list.closest<HTMLElement>('.viewer')
  if (!viewer) return null
  // Also when it opens, and when the window gets another size.
  let isShown = false
  const observer = new ResizeObserver(() => {
    const wasShown = isShown
    isShown = list.clientHeight > 0
    if (isShown) bringIntoView(list, wasShown ? 'resized' : 'opened')
  })
  observer.observe(list)
  const watched = watchViewerNotes({
    ...notes,
    viewer,
    deletes,
    show: show.notes,
  })
  const edit = (note: ViewerNote) =>
    viewer.dispatchEvent(new CustomEvent('sticky-note-edit', { detail: note }))
  // The sheet asks whether a page has a note already (NoteAsked).
  const answer = (event: Event) => {
    const { detail } = event as CustomEvent<NoteAsked>
    detail.note = watched.on(detail.page)
  }
  viewer.addEventListener('sticky-note-ask', answer)
  const readStuck = (event: Event) =>
    show.stuck((event as CustomEvent<string>).detail)
  viewer.addEventListener('viewer-note-stuck', readStuck)
  const readWriting = () =>
    show.writing(
      list.closest('.slide-page')?.hasAttribute('data-writing') ?? false,
    )
  viewer.addEventListener('viewer-writing-changed', readWriting)
  let total: number | null = null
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
    say,
  })
  window.addEventListener('pagehide', leave)
  const stops = [
    () => observer.disconnect(),
    () => viewer.removeEventListener('viewer-note-stuck', readStuck),
    () => viewer.removeEventListener('sticky-note-ask', answer),
    () => viewer.removeEventListener('viewer-writing-changed', readWriting),
    () => window.removeEventListener('pagehide', leave),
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
 * Brings the newly stuck note into sight, even if the reader turned the page while
 * writing (F48-AC155), or else those of the page in view, starting with the first if they
 * do not all fit (F48-AC160). Beside the slides only the list is scrolled, and under them
 * the page (F48-AC162).
 */
export function bringIntoView(list: HTMLElement, change: Change) {
  const stuck = list.querySelectorAll<HTMLElement>('[data-new]')
  const target = stuck.length
    ? stuck
    : list.querySelectorAll<HTMLElement>('[data-here="page"]')
  const [first, last] = [target[0], target[target.length - 1]]
  const page = list.closest('.slide-page')
  if (page && heldSlides(page)) {
    movePage(page, list, [first, last], change)
    return
  }
  if (!first || !last || list.scrollHeight <= list.clientHeight) return
  const top = scrolledTo(
    { top: first.offsetTop, bottom: last.offsetTop + last.offsetHeight },
    { scrolled: list.scrollTop, height: list.clientHeight },
  )
  const isStill =
    change === 'opened' ||
    change === 'resized' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  list.scrollTo({ top, behavior: isStill ? 'auto' : 'smooth' })
}
