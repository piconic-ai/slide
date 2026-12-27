import { seekFraction } from './page-nav'

export type SeekTab = { pages: number[]; percent: number; current: boolean }

export function seekTabs({
  pages,
  total,
  width,
  page,
}: {
  pages: readonly number[]
  total: number | null
  width: number
  page: number | null
}): SeekTab[] {
  if (
    total === null ||
    !Number.isSafeInteger(total) ||
    !Number.isFinite(width) ||
    width <= 0
  )
    return []
  // A note past the end is one of the last page (F48-AC129).
  const sorted = [...new Set(pages.map((p) => Math.min(p, total)))]
    .filter((p) => Number.isInteger(p) && p >= 1)
    .sort((a, b) => a - b)
  const groups: number[][] = []
  let previous = 0
  for (const p of sorted) {
    // Compare page distances directly so rounding pixel positions cannot merge a 12px gap.
    if (!groups.length || (p - previous) * width >= 12 * (total - 1))
      groups.push([])
    groups[groups.length - 1].push(p)
    previous = p
  }
  return groups.map((group) => {
    const mean = group.reduce((sum, p) => sum + p, 0) / group.length
    return {
      pages: group,
      percent: 100 * seekFraction({ kind: 'seek', page: mean, total }),
      current: page !== null && group.includes(page),
    }
  })
}
