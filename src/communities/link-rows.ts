/** The id of the field of a link, counted from 0. */
export const linkRowId = (index: number) => `community-link-${index}`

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

/** What is still wrong with the links: nothing with one that is what is saved again. */
export const stillWrong = <Problem>(
  problems: readonly (Problem | null)[],
  values: readonly string[],
  saved: readonly (string | undefined)[],
) =>
  problems.map((problem, index) =>
    values[index] === saved[index] ? null : problem,
  )
