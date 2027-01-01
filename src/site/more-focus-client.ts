/**
 * Makes a change after which the pressed button may be gone. If it goes while
 * it has the focus, the focus moves on to `next`, the first of what the press
 * brought, and not back to the top of the page.
 */
export function keepFocus(
  button: HTMLElement,
  change: () => void,
  next: () => HTMLElement | null | undefined,
) {
  const held = document.activeElement === button
  change()
  // What the change draws is there once the current turn is over.
  if (held)
    queueMicrotask(() => {
      if (button.getClientRects().length === 0) next()?.focus()
    })
}

/**
 * Moves the row that a phone has for a list (F44-AC60) to a card in it: what is added
 * to the end stands out of sight there. Says whether the card is there by now.
 */
export function showInRow(card: HTMLElement | undefined) {
  const row = card?.parentElement
  if (!card?.getClientRects().length || !row) return false
  if (row.scrollWidth > row.clientWidth) {
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
    const [to, from] = [card, row].map((each) => each.getBoundingClientRect())
    // It comes to rest where the row stops, at the beginning of the card.
    row.scrollBy({
      left: to!.left - from!.left,
      behavior: isStill ? 'auto' : 'smooth',
    })
  }
  return true
}
