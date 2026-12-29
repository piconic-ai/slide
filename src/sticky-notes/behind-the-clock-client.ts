import { AT_EDGE, NOTES_TAB } from './notes-tab'

/** Safari has taken notice by then. */
const A_MOMENT = 300

/**
 * Safari paints the room behind the clock with what is held at the upper edge of the
 * window, as the slides are over the notes (F48-AC162), and leaves it so once that is gone,
 * until it finds something else there. So when they leave the edge again, from over the
 * notes or from over the words that are back in their place, the ground of the page is held
 * there for a moment: `.notes-ground`, which is as low and as faint as something may be for
 * Safari to see it.
 */
export function clearTheClock(page: Element, ground: HTMLElement) {
  const slides = page.querySelector('.stage')
  if (!slides) return () => {}
  let wereAtEdge = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = () => {
    const areAtEdge = Math.abs(slides.getBoundingClientRect().top) < 1
    if (areAtEdge === wereAtEdge) return
    wereAtEdge = areAtEdge
    clearTimeout(timer)
    const wereHeld = page.hasAttribute(NOTES_TAB) || page.hasAttribute(AT_EDGE)
    ground.hidden = areAtEdge || !wereHeld
    timer = setTimeout(() => (ground.hidden = true), A_MOMENT)
  }
  look()
  window.addEventListener('scroll', look, { passive: true })
  return () => {
    clearTimeout(timer)
    window.removeEventListener('scroll', look)
  }
}
