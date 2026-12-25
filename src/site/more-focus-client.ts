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
