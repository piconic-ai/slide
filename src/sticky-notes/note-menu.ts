/** Arrow navigation wraps across the swatches and any additional actions. */
export function nextMenuIndex(key: string, index: number, count: number) {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return index <= 0 ? count - 1 : index - 1
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count
    default:
      return null
  }
}

/** Reserve the missing space below the trigger, up to the space above the card. */
export function menuLift(bounds: {
  buttonBottom: number
  menuHeight: number
  viewportHeight: number
  cardTop: number
  gap: number
}): number {
  const { buttonBottom, menuHeight, viewportHeight, cardTop, gap } = bounds
  if (menuHeight <= 0 || viewportHeight <= 0) return 0
  return Math.max(
    0,
    Math.min(cardTop, buttonBottom + menuHeight + gap - viewportHeight),
  )
}
