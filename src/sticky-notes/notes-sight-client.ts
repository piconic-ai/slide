import { scrolledTo } from './notes-in-view'

/** What a reader does as they come to the notes, and not only to the slides. */
const TOUCHES = ['pointerdown', 'wheel', 'touchmove', 'focusin']

/**
 * Keeps the notes of the page in view where they are seen, by scrolling the notes and
 * nothing else (F48-AC114). Where there is no room for all of them, it is the first
 * ones, until their reader is at one of them: from then on they stay where they are
 * (F48-AC145).
 */
export function keepInSight(list: HTMLElement) {
  let isTouched = false
  function scroll(
    first: HTMLElement,
    last: HTMLElement,
    isAtOnce: boolean,
    isComing = !isTouched,
  ) {
    if (list.scrollHeight <= list.clientHeight) return
    const top = scrolledTo(
      { top: first.offsetTop, bottom: last.offsetTop + last.offsetHeight },
      { scrolled: list.scrollTop, height: list.clientHeight },
      isComing,
    )
    const still =
      isAtOnce || matchMedia('(prefers-reduced-motion: reduce)').matches
    list.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
  }
  function bring(isAtOnce: boolean) {
    const here = list.querySelectorAll<HTMLElement>('[data-here="page"]')
    const [first, last] = [here[0], here[here.length - 1]]
    if (first && last) scroll(first, last, isAtOnce)
  }
  const touched = () => {
    isTouched = true
  }
  for (const touch of TOUCHES)
    list.addEventListener(touch, touched, { passive: true })
  // Also as the page opens, as the sheet takes some of their place, and as the window
  // gets another size.
  const observer = new ResizeObserver(() => bring(true))
  observer.observe(list)
  return {
    /** The notes are others, or another page is in view, to whose notes they move. */
    settle(isTurned: boolean) {
      if (isTurned) isTouched = false
      bring(false)
    },
    /** One was stuck just now. It is seen at once, where the sheet was. */
    show(note: HTMLElement) {
      isTouched = true
      scroll(note, note, true, true)
    },
    dispose() {
      observer.disconnect()
      for (const touch of TOUCHES) list.removeEventListener(touch, touched)
    },
  }
}
