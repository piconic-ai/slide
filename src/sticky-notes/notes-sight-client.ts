import { scrolledTo } from './notes-in-view'

/** What a reader does as they come to the notes, and not only to the slides. */
const TOUCHES = ['pointerdown', 'wheel', 'touchmove', 'focusin']

/**
 * Keeps the notes of the page in view where they are seen, or the one that was stuck
 * last, by scrolling the notes and nothing else (F48-AC160, F48-AC155). Once their reader
 * is at them, they stay where they are until the page turns, whatever becomes of them
 * (F48-AC145).
 */
export function keepInSight(list: HTMLElement) {
  let kept: 'page' | 'nothing' | HTMLElement = 'page'
  function bring(isAtOnce: boolean) {
    // It may be deleted by now.
    if (typeof kept === 'object' && !kept.isConnected) kept = 'page'
    if (kept === 'nothing' || list.scrollHeight <= list.clientHeight) return
    const here =
      kept === 'page'
        ? list.querySelectorAll<HTMLElement>('[data-here="page"]')
        : [kept]
    const [first, last] = [here[0], here[here.length - 1]]
    if (!first || !last) return
    const top = scrolledTo(
      { top: first.offsetTop, bottom: last.offsetTop + last.offsetHeight },
      { scrolled: list.scrollTop, height: list.clientHeight },
    )
    if (top === list.scrollTop) return
    const still =
      isAtOnce || matchMedia('(prefers-reduced-motion: reduce)').matches
    list.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
  }
  const touched = () => {
    kept = 'nothing'
  }
  for (const touch of TOUCHES)
    list.addEventListener(touch, touched, { passive: true })
  const again = () => bring(true)
  // Also as the page opens, as the sheet takes some of their place, as they get a place
  // on a tab, and as the window gets another size.
  const observer = new ResizeObserver(again)
  observer.observe(list)
  // They are of another height in the letters that come later.
  document.fonts.addEventListener('loadingdone', again)
  return {
    /** The notes are others, or another page is in view, to whose notes they move. */
    settle(isTurned: boolean) {
      if (isTurned) kept = 'page'
      bring(false)
    },
    /** One was stuck just now. It is seen at once, where the sheet was. */
    show(note: HTMLElement) {
      kept = note
      bring(true)
    },
    dispose() {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', again)
      for (const touch of TOUCHES) list.removeEventListener(touch, touched)
    },
  }
}
