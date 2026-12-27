/** What is free between a button and its menu. */
const GAP = 4

type Box = Readonly<{ top: number; bottom: number; right: number }>

/**
 * Where a menu stands in the window: under its button and ending with it, or over
 * it where there is no room below and some above, or else as low as all of it is
 * seen.
 */
export function menuPlace(
  button: Box,
  height: number,
  screen: Readonly<{ width: number; height: number }>,
) {
  const right = Math.max(0, screen.width - button.right)
  const under = button.bottom + GAP
  const lowest = screen.height - height - GAP
  // Never past the edge, where the button goes when the page moves under the menu.
  const within = (from: number) => Math.max(GAP, Math.min(from, lowest))
  return under > lowest && button.top > height + GAP
    ? { right, bottom: within(screen.height - button.top + GAP) }
    : { right, top: within(under) }
}

/** Which of so many items a key moves on to; null for a key that moves nowhere. */
export function nextItem(key: string, at: number, items: number) {
  if (items === 0) return null
  switch (key) {
    case 'ArrowDown':
      return (at + 1) % items
    case 'ArrowUp':
      return (at <= 0 ? items : at) - 1
    case 'Home':
      return 0
    case 'End':
      return items - 1
    default:
      return null
  }
}
