import { scrolledTo } from './notes-in-view'

const rectOf = (part: Element) => part.getBoundingClientRect()

/**
 * The slides of a page on which the stylesheet holds them, with the row of their pages,
 * at the upper edge of the window over the notes that one reads on a phone (F48-AC162).
 * Null where it does not, as on a wide screen and on a phone held sideways. While they
 * fill the window nothing is held, but the page is moved for what one comes back to.
 */
export function heldSlides(page: Element) {
  const slides = page.querySelector('.stage')
  const styles = getComputedStyle(page)
  if (!slides || !styles.getPropertyValue('--held')) return null
  const row = page.querySelector('.viewer-nav') ?? slides
  // The first row of the page is that of the author. Once they are held, the slides do
  // not tell themselves where their place in it is.
  const author = parseFloat(styles.gridTemplateRows)
  return {
    /** Where that place is in the window: over it, or they are further down than its edge. */
    top: rectOf(page).top + author,
    /** How far down the window they reach with the row of pages once they are held. */
    under: rectOf(row).bottom - rectOf(slides).top,
  }
}

/** Whether slides are held at the upper edge of the window by now. */
export const areAtEdge = (held: ReturnType<typeof heldSlides>) =>
  held !== null && held.top < 1

/** Stands the page there, whatever move of it is under way. */
export function standAt(top: number) {
  // Sent to where it is, a page that is on its way goes on in Firefox.
  for (const near of [Math.abs(top - 1), top])
    window.scrollTo({ top: near, behavior: 'instant' })
}

/** What became of the notes, or of the page in view. */
export type Change = 'opened' | 'resized' | 'turned' | 'stuck' | 'other'

/**
 * Where the page goes as the notes come out, if they are not all seen as it is: up to
 * where the tabs are right under the row of pages. It ends with the notes, and so goes no
 * further than they need. Null where it stays.
 */
function openedAt(page: Element, list: Element, under: number) {
  const at = window.scrollY
  const tabs = page.querySelector('.notes-tabs')
  const most = tabs ? rectOf(tabs).top + at - under : at
  const areSeen = rectOf(list).bottom <= window.innerHeight && at <= most
  return areSeen ? null : most
}

/** What a reader does, and so an end to the move that the page may be on. */
const DEEDS: readonly Change[] = ['opened', 'turned', 'stuck']

/**
 * Moves the page under the slides that are held, no further than it takes for some of the
 * notes to be seen, from the first of them to the last. Where one reads is up to them: it
 * moves as the notes come out, as one is stuck, and as the slides are turned, but then
 * neither while one writes nor from under a finger on the row of pages.
 */
export function movePage(
  page: Element,
  list: Element,
  [first, last]: readonly (Element | undefined)[],
  change: Change,
) {
  const held = heldSlides(page)
  if (!held || !DEEDS.includes(change)) return
  const at = window.scrollY
  if (change === 'turned') {
    if (page.hasAttribute('data-writing')) return
    if (!areAtEdge(held)) return standAt(at)
  }
  const { under } = held
  const scrolled = change === 'opened' ? openedAt(page, list, under) : at
  if (scrolled === null) return
  const height = window.innerHeight - under
  const top =
    first && last
      ? scrolledTo(
          {
            top: rectOf(first).top + at - under,
            bottom: rectOf(last).bottom + at - under,
          },
          { scrolled, height },
        )
      : scrolled
  const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches
  // Also where it is there already: it may be on its way to the notes of another page.
  window.scrollTo({ top, behavior: isCalm ? 'auto' : 'smooth' })
}
