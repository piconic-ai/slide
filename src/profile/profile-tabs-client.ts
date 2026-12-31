/** Centre the active link inside its scrollable strip without scrolling the document. */
export function revealProfileTab(row: HTMLElement) {
  const open = row.querySelector('[aria-current="page"]')
  if (!open || row.scrollWidth <= row.clientWidth) return
  const rowBox = row.getBoundingClientRect()
  const openBox = open.getBoundingClientRect()
  row.scrollLeft +=
    openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
}

/** Whether a move goes along the strip, not up or down the page with the strip under it. */
const isSideways = (x: number, y: number) => Math.abs(x) > Math.abs(y)

/**
 * Keep the active link in view while the links change width, as they do when the faces
 * of the service come, one after another. A reader who moves the strip is left where
 * they are, and one who reaches a link with the keyboard. That is told by what they do,
 * not by where the strip stands: the browser moves it, too, where the links have grown
 * narrow (F21-AC66).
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
  row.addEventListener(
    'wheel',
    ({ deltaX, deltaY, shiftKey }) => {
      if (shiftKey || isSideways(deltaX, deltaY)) leave()
    },
    told,
  )
  let start: Touch | undefined
  row.addEventListener(
    'touchstart',
    ({ touches }) => (start = touches[0]),
    told,
  )
  row.addEventListener(
    'touchmove',
    ({ touches: [now] }) => {
      if (!start || !now) return
      if (isSideways(now.clientX - start.clientX, now.clientY - start.clientY))
        leave()
    },
    told,
  )
  // Its scroll bar is none of its links.
  row.addEventListener(
    'pointerdown',
    ({ pointerType, target }) => {
      if (pointerType === 'mouse' && target === row) leave()
    },
    told,
  )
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
