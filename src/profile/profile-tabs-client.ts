/** Centre the active link inside its scrollable strip without scrolling the document. */
export function revealProfileTab(row: HTMLElement) {
  const open = row.querySelector('[aria-current="page"]')
  if (!open || row.scrollWidth <= row.clientWidth) return
  const rowBox = row.getBoundingClientRect()
  const openBox = open.getBoundingClientRect()
  row.scrollLeft +=
    openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
}

/**
 * Bring the active link into view, and once more when the faces of the service
 * have come: the links change width with them. A reader who has moved the strip
 * in the meantime is left where they are.
 */
export async function keepProfileTabInView(
  row: HTMLElement,
  faces: () => Promise<unknown>,
) {
  revealProfileTab(row)
  const left = row.scrollLeft
  let width = row.scrollWidth
  let moved = false
  const waiting = new AbortController()
  row.addEventListener(
    'scroll',
    () => {
      // When the links grow narrow, the browser moves the strip back by itself,
      // to its new end.
      const end = row.scrollWidth - row.clientWidth
      const cut = row.scrollWidth !== width && row.scrollLeft >= end - 1
      width = row.scrollWidth
      if (!cut && row.scrollLeft !== left) moved = true
    },
    { passive: true, signal: waiting.signal },
  )
  await faces()
  waiting.abort()
  if (!moved) revealProfileTab(row)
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
