import { framePageNavigation } from '../share/frame-page-navigation-client'
import type { InView } from './notes-in-view'
import type { ViewerNote } from './viewer-list'
import {
  watchPageInView,
  watchViewerNotes,
  type NoteDeletes,
} from './viewer-notes-client'

/** What the page of some slides says of the notes on them. */
export type NotesOf = Readonly<{
  /** The share path of the slides; null for slides that turn their own pages. */
  slide: string | null
  /** The page they open on. */
  page: number | null
  first: readonly ViewerNote[]
  endpoint: string
  externalKey?: string | undefined
}>

/**
 * Keeps the notes beside the slides in step with what the reader does on the page:
 * which notes there are, and which page is in view.
 */
export function connectNotes(
  list: HTMLElement,
  { slide, page, ...notes }: NotesOf,
  deletes: NoteDeletes,
  show: {
    notes: (notes: ViewerNote[]) => void
    view: (view: InView) => void
    /** Whether the card of the last page lies over the slides. */
    card: (isOpen: boolean) => void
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
  const stops = [
    () => observer.disconnect(),
    () => viewer.removeEventListener('viewer-end-card-changed', readCard),
    watchViewerNotes({
      ...notes,
      viewer,
      deletes,
      show: show.notes,
    }),
  ]
  const frame = viewer.querySelector<HTMLIFrameElement>(
    'iframe#deck[data-share]',
  )
  const navigation = slide !== null && frame ? framePageNavigation(frame) : null
  if (navigation)
    stops.push(watchPageInView(viewer, page, show.view), navigation.dispose)
  return {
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
  list.closest('.slide-page')?.toggleAttribute('data-notes', isOut)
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
