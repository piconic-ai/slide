export type ReadingWindowInput = {
  count: number
  scrollTop: number
  viewportHeight: number
  stride: number
}

export const READING_WINDOW_BEFORE = 2
export const READING_WINDOW_AFTER = 3
export const READING_RETAIN_EXTRA = 10

export function readingWindow({
  count,
  scrollTop,
  viewportHeight,
  stride,
}: ReadingWindowInput): { first: number; last: number } | null {
  if (
    ![count, scrollTop, viewportHeight, stride].every(Number.isFinite) ||
    count < 1 ||
    viewportHeight <= 0 ||
    stride <= 0
  )
    return null
  const top = Math.max(0, scrollTop)
  const pageAt = (offset: number) =>
    Math.max(1, Math.min(count, Math.floor(offset / stride) + 1))
  return {
    first: Math.max(1, pageAt(top) - READING_WINDOW_BEFORE),
    last: Math.min(
      count,
      pageAt(top + viewportHeight - 1) + READING_WINDOW_AFTER,
    ),
  }
}

export function retainReadingFrames(
  retained: readonly number[],
  window: { first: number; last: number } | null,
  extra = READING_RETAIN_EXTRA,
): number[] {
  if (!window) return []
  const { first, last } = window
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1 ||
    last < first
  )
    return []

  const pages = Array.from(
    { length: last - first + 1 },
    (_, index) => first + index,
  )
  const limit =
    Number.isInteger(extra) && extra >= 0 ? extra : READING_RETAIN_EXTRA

  const distance = (page: number) => Math.max(first - page, page - last)
  const outside = [...new Set(retained)]
    .filter((page) => Number.isInteger(page) && page >= 1 && distance(page) > 0)
    .sort((a, b) => distance(a) - distance(b) || a - b)
    .slice(0, limit)
  return pages.concat(outside).sort((a, b) => a - b)
}
