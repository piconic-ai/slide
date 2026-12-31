/** What the rows hold once one is taken away: those after it move up, and the last is empty. */
export function withoutRow(values: readonly string[], index: number) {
  const remaining = values.filter((_, i) => i !== index)
  if (remaining.length < values.length) remaining.push('')
  return remaining
}

/** How many rows to show: as many as now, and every one that holds something. */
export function rowsShown(values: readonly string[], shown: number) {
  return Math.max(1, shown, values.findLastIndex((value) => value !== '') + 1)
}
