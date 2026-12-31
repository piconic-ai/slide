/** Centre the active link inside its scrollable strip without scrolling the document. */
export function revealProfileTab(row: HTMLElement) {
  const open = row.querySelector('[aria-current="page"]')
  if (!open || row.scrollWidth <= row.clientWidth) return
  const rowBox = row.getBoundingClientRect()
  const openBox = open.getBoundingClientRect()
  row.scrollLeft +=
    openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
}

/** What readers move the strip with. The browser moves it by itself without any of these. */
const TOUCHES = ['wheel', 'touchstart', 'pointerdown'] as const

/**
 * Keep the active link in view while the links change width, as they do when the faces
 * of the service come, one after another. A reader who has moved the strip is left where
 * they are, and one who reaches a link with the keyboard. What the strip was moved by is
 * not to be told from where it stands: the browser moves it, too, where the links have
 * grown narrow (F21-AC66).
 */
export function keepProfileTabInView(row: HTMLElement) {
  revealProfileTab(row)
  const watching = new AbortController()
  const widths = new ResizeObserver(() => revealProfileTab(row))
  for (const link of row.children) widths.observe(link)
  const leave = () => {
    widths.disconnect()
    watching.abort()
  }
  const told = { passive: true, signal: watching.signal }
  // Somebody who scrolls the page with the strip under their finger does not move it.
  let isTouched = false
  for (const touch of TOUCHES)
    row.addEventListener(touch, () => (isTouched = true), told)
  row.addEventListener('scroll', () => isTouched && leave(), told)
  row.addEventListener('focusin', leave, told)
  return leave
}

/**
 * Bring a link the keyboard reaches all the way into the strip: a browser
 * leaves one that is only cut off at the edge where it is. A press focuses a
 * link too, and one that moved under the finger would not be followed.
 */
export function revealReachedTab(event: FocusEvent) {
  const link = event.target as HTMLElement
  if (link.matches(':focus-visible'))
    link.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
