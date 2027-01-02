import { heldSlides, movePage, type Change } from './held-slides-client'
import { scrolledTo } from './notes-in-view'

/** What a reader does as they come to the notes, and not only to the slides. */
const TOUCHES = ['pointerdown', 'wheel', 'touchmove', 'focusin']

/**
 * Keeps the notes of the page in view where they are seen, or the one that was stuck
 * last (F48-AC160, F48-AC155): beside the slides by scrolling the notes and nothing else,
 * and under them the page (F48-AC162). Once their reader is at them, they stay where they
 * are until the page turns, whatever becomes of them (F48-AC145).
 */
export function keepInSight(list: HTMLElement) {
  let kept: 'page' | 'nothing' | HTMLElement = 'page'
  /** They are on their way to those of a page, which may not be in view any more. */
  let isMoving = false
  function bring(change: Change) {
    // It may be deleted by now.
    if (typeof kept === 'object' && !kept.isConnected) kept = 'page'
    if (kept === 'nothing') return
    const here =
      kept === 'page'
        ? list.querySelectorAll<HTMLElement>('[data-here="page"]')
        : [kept]
    const [first, last] = [here[0], here[here.length - 1]]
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
    if (top === list.scrollTop && !isMoving) return
    isMoving =
      (change === 'turned' || change === 'other') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    list.scrollTo({ top, behavior: isMoving ? 'smooth' : 'auto' })
  }
  const touched = () => {
    kept = 'nothing'
  }
  const arrived = () => {
    isMoving = false
  }
  list.addEventListener('scrollend', arrived)
  for (const touch of TOUCHES)
    list.addEventListener(touch, touched, { passive: true })
  const again = () => bring('resized')
  // Also as the page opens, as the sheet takes some of their place, as they get a place
  // on a tab, and as the window gets another size.
  let isShown = false
  const observer = new ResizeObserver(() => {
    const wasShown = isShown
    isShown = list.clientHeight > 0
    if (!isShown) return
    // One comes to them anew.
    if (!wasShown && kept === 'nothing') kept = 'page'
    bring(wasShown ? 'resized' : 'opened')
  })
  observer.observe(list)
  // They are of another height in the letters that come later.
  document.fonts.addEventListener('loadingdone', again)
  return {
    /** The notes are others, or another page is in view, to whose notes they move. */
    settle(isTurned: boolean) {
      if (isTurned) kept = 'page'
      bring(isTurned ? 'turned' : 'other')
    },
    /** One was stuck just now. It is seen at once, where the sheet was. */
    show(note: HTMLElement) {
      kept = note
      bring('stuck')
    },
    dispose() {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', again)
      list.removeEventListener('scrollend', arrived)
      for (const touch of TOUCHES) list.removeEventListener(touch, touched)
    },
  }
}
