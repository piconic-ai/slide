/**
 * Closes the card of the last page only for a press that both starts and ends beside it.
 * A drag between the card and the backdrop, either way, leaves it open: the
 * click then lands on the common ancestor, so the release is read on its own.
 */
export function createBackdropPress<Press>(
  onBackdrop: (press: Press) => boolean,
  close: () => void,
) {
  let startedOutside = false
  let endedOutside = false
  return {
    down(press: Press) {
      startedOutside = onBackdrop(press)
      endedOutside = false
    },
    up(press: Press) {
      endedOutside = onBackdrop(press)
    },
    click(press: Press) {
      if (startedOutside && endedOutside && onBackdrop(press)) close()
      startedOutside = endedOutside = false
    },
  }
}

/**
 * One writes on the card of the last page while it is there, and not on a sheet beside
 * it (F48-AC139). Says whether the card took over.
 */
export function handOffToEndCard(
  viewer:
    | {
        hasAttribute(name: string): boolean
        querySelector(selector: string): { focus(): void } | null
      }
    | null
    | undefined,
) {
  if (!viewer?.hasAttribute('data-end-card-open')) return false
  // While its memo is still loading (disabled), focus the card itself.
  ;(
    viewer.querySelector('.end-card textarea:not([disabled])') ??
    viewer.querySelector('.end-card')
  )?.focus()
  return true
}
