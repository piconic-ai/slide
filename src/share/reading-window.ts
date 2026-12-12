export type ReadingWindowInput = {
  count: number
  scrollTop: number
  viewportHeight: number
  stride: number
}

export const READING_WINDOW_BEFORE = 2
export const READING_WINDOW_AFTER = 3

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
