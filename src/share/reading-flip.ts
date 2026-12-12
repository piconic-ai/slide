/** What the next signature says about the deck. */
export type FlipStep =
  | { kind: 'more'; signatures: readonly string[] }
  | { kind: 'end'; signatures: readonly string[] }
  | { kind: 'overflow' }

export function flipStep(
  known: readonly string[],
  latest: string,
  max: number,
): FlipStep {
  // An invalid limit cannot bound the probe, so stop with the same result as an exhausted limit.
  if (!Number.isInteger(max) || max < 1) return { kind: 'overflow' }
  if (latest === known[0] || latest === known[known.length - 1])
    return { kind: 'end', signatures: [...known] }
  if (known.length >= max) return { kind: 'overflow' }
  return { kind: 'more', signatures: [...known, latest] }
}

export function flipsToPage(
  signatures: readonly string[],
  page: number,
  current: string,
): number | null {
  if (!Number.isInteger(page) || page < 1 || page > signatures.length)
    return null
  const target = page - 1
  if (signatures[target] === current) return 0
  const start = Math.max(0, signatures.indexOf(current))
  return start <= target ? target - start : null
}
