/** The row that a phone has for a list (F44-AC60), and not a list that stands in rows. */
function rowOf(card: HTMLElement) {
  const row = card.parentElement
  return row && row.scrollWidth > row.clientWidth ? row : null
}

/** Whether all of a card is to be seen, from one side to the other. */
export function isInRow(card: HTMLElement) {
  const row = rowOf(card)
  if (!row) return true
  const [at, seen] = [card, row].map((each) => each.getBoundingClientRect())
  return at!.left >= seen!.left && at!.right <= seen!.right
}

/** Moves the row of a card to it: it stands then where the first one does at first. */
export function moveRow(card: HTMLElement, behavior: ScrollBehavior) {
  const row = rowOf(card)
  if (!row) return
  const [to, from] = [card, row].map((each) => each.getBoundingClientRect())
  const beside = Number.parseFloat(getComputedStyle(row).paddingLeft) || 0
  row.scrollBy({ left: to!.left - from!.left - beside, behavior })
}
