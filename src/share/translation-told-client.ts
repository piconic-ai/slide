/** Kept in this browser once its reader has seen in words that a translation is one. */
const TOLD = 'translation-told'

/** So far under the mark do the words reach: 14px under the row, which ends 2px below it. */
const WORDS = 16

/** For a browser that keeps nothing. */
let isTold = false

/**
 * Whether one sees the mark, and has room for the words under it. Much may lie over the
 * mark, as slides in full screen do, or hide it, so the page is asked what is there.
 */
function isSeen(mark: Element) {
  if (document.hidden) return false
  const { left, right, top, bottom } = mark.getBoundingClientRect()
  const x = (left + right) / 2
  const there = document.elementFromPoint(x, (top + bottom) / 2)
  return mark.contains(there) && bottom + WORDS <= window.innerHeight
}

/** Whether they have not seen it yet, and would now, under the mark. */
export function isNewsAt(mark: Element) {
  if (isTold || !isSeen(mark)) return false
  try {
    return localStorage.getItem(TOLD) === null
  } catch {
    return true
  }
}

export function keepTold() {
  isTold = true
  try {
    localStorage.setItem(TOLD, '')
  } catch {
    // It holds for this page.
  }
}
