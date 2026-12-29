import { areAtEdge, heldSlides } from './held-slides-client'
import { AT_EDGE, NOTES_TAB } from './notes-tab'

const pageOf = (row: Element) => row.closest<HTMLElement>('.slide-page')

/**
 * Keeps the tabs in step with the notes: whether there are any, and that one is stuck,
 * which is to be seen (F48-AC155).
 */
export function connectNotesTab(
  row: HTMLElement,
  tell: {
    hasNotes: (hasNotes: boolean) => void
    choose: (isChosen: boolean) => void
  },
) {
  const viewer = row.closest('.viewer')
  const page = pageOf(row)
  if (page?.hasAttribute(NOTES_TAB)) tell.choose(true)
  const counted = (event: Event) =>
    tell.hasNotes((event as CustomEvent<number>).detail > 0)
  const stuck = () => tell.choose(true)
  viewer?.addEventListener('viewer-notes-changed', counted)
  viewer?.addEventListener('viewer-note-stuck', stuck)
  return () => {
    viewer?.removeEventListener('viewer-notes-changed', counted)
    viewer?.removeEventListener('viewer-note-stuck', stuck)
  }
}

/** Shows the notes in the place of the words under the slides, or the words again (F48-AC162). */
export function showNotes(row: HTMLElement, isOut: boolean) {
  const page = pageOf(row)
  if (!page) return
  const held = heldSlides(page)
  page.toggleAttribute(NOTES_TAB, isOut)
  if (isOut) page.removeAttribute(AT_EDGE)
  const slides = page.querySelector('.stage')
  if (isOut || !held || !slides) return
  // No longer held at the upper edge of the window, the slides stay there. If the page
  // was still on its way to the notes, and they were not there yet, it stops.
  const wereAtEdge = areAtEdge(held)
  page.toggleAttribute(AT_EDGE, wereAtEdge)
  const at = window.scrollY
  const stay = () => {
    const { top } = slides.getBoundingClientRect()
    const to = wereAtEdge ? window.scrollY + top : at
    // Sent to where it is, a page that is on its way goes on in Firefox.
    for (const place of [Math.abs(to - 1), to])
      window.scrollTo({ top: place, behavior: 'instant' })
  }
  stay()
  // Chrome lets a little of the way come after that.
  requestAnimationFrame(stay)
}
