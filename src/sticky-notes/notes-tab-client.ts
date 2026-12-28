import { NOTES_TAB } from './notes-tab'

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
  const stuck = () => {
    // Where they are chosen already, there is one more now, once it is drawn.
    queueMicrotask(() => {
      if (page?.hasAttribute(NOTES_TAB) && hasTabs(row)) place(page)
    })
    tell.choose(true)
  }
  // The room for the notes is another in a window that is turned, and under a title that
  // comes in another language, or with a line that says so. Once that is laid out.
  let frame = 0
  const changed = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (page?.hasAttribute(NOTES_TAB)) placeAgain(row, page)
    })
  }
  const over = new ResizeObserver(changed)
  const parts = page?.querySelectorAll('.slide-head > :not(.papers)') ?? []
  for (const part of parts) over.observe(part)
  viewer?.addEventListener('viewer-notes-changed', counted)
  viewer?.addEventListener('viewer-note-stuck', stuck)
  window.addEventListener('resize', changed)
  return () => {
    over.disconnect()
    cancelAnimationFrame(frame)
    viewer?.removeEventListener('viewer-notes-changed', counted)
    viewer?.removeEventListener('viewer-note-stuck', stuck)
    window.removeEventListener('resize', changed)
  }
}

/** Less than this is no place to read notes in. */
const LOWEST = 160

/** The height of a note of one line. */
const ONE_NOTE = 44

const topOf = (page: HTMLElement, part: string) =>
  page.querySelector(part)?.getBoundingClientRect().top ?? 0

/**
 * Gives the notes the height that is left of the window under the title while the
 * slides are at its upper edge. Where the slides take nearly all of it, as on a phone
 * held sideways, the notes go on down the page instead. Tells whether they have one.
 */
function giveHeight(page: HTMLElement) {
  const notes = page.querySelector('.papers')
  if (!notes) return false
  const above = Math.round(topOf(page, '.papers') - topOf(page, '.stage'))
  page.style.setProperty('--above-notes', `${above}px`)
  page.setAttribute(NOTES_TAB, 'scroll')
  // The stylesheet knows how low the bars of a browser can make the window.
  const isRoom = parseFloat(getComputedStyle(notes).maxHeight) >= LOWEST
  if (!isRoom) page.setAttribute(NOTES_TAB, '')
  return isRoom
}

/** Whether the page is laid out with the tabs: on a wide screen it is not. */
const hasTabs = (row: HTMLElement) => row.getClientRects().length > 0

/**
 * Places the notes under the title. The slides go to the upper edge of the window where
 * the notes would else go on below the lower one, and stay in sight while one reads them.
 * On a phone that is too low for that they go there if it brings a note into sight, or a
 * press on the tab would show nothing: not on one held sideways, nor as it is turned.
 */
function place(page: HTMLElement, isTurned = false) {
  const hasHeight = giveHeight(page)
  // Not where they were before: a page that is lower now has moved by itself.
  const slides = topOf(page, '.stage')
  const notes = page.querySelector('.papers')?.getBoundingClientRect()
  if (!notes || slides === 0) return
  const lowest = window.innerHeight - ONE_NOTE
  const isMoved = hasHeight
    ? slides < 0 || notes.bottom > window.innerHeight
    : !isTurned && notes.top > lowest && notes.top - slides <= lowest
  if (!isMoved) return
  const isCalm =
    isTurned || matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollBy({ top: slides, behavior: isCalm ? 'auto' : 'smooth' })
}

/**
 * The page is moved only where the notes had no height of their own until now, as on a
 * phone held sideways. A phone changes the height of the window while one scrolls, too.
 */
function placeAgain(row: HTMLElement, page: HTMLElement) {
  if (!hasTabs(row)) page.setAttribute(NOTES_TAB, '')
  else if (page.getAttribute(NOTES_TAB) === 'scroll') giveHeight(page)
  else place(page, true)
}

/** Shows the notes in the place of the words under the slides, or the words again (F48-AC159). */
export function showNotes(row: HTMLElement, isOut: boolean) {
  const page = pageOf(row)
  if (!page) return
  page.toggleAttribute(NOTES_TAB, isOut)
  if (isOut && hasTabs(row)) place(page)
}
