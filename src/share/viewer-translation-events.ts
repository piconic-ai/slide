import type { ReadingWindowInput, readingWindow } from './reading-window'

export const TRANSLATION_SHOWN_EVENT = 'viewer-translation-shown'
export const TRANSLATION_ORIGINAL_EVENT = 'viewer-translation-original'
export const READING_TRANSLATION_POSITION_EVENT = 'reading-translation-position'
export const READING_TRANSLATION_CLOSED_EVENT = 'reading-translation-closed'

export type ReadingTranslationPosition = ReadingWindowInput & {
  range: NonNullable<ReturnType<typeof readingWindow>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function parseReadingTranslationPosition(
  detail: unknown,
): ReadingTranslationPosition | null {
  if (!isRecord(detail)) return null
  const { count, scrollTop, viewportHeight, stride, range } = detail
  if (!isPositiveInteger(count) || !isFiniteNumber(scrollTop)) return null
  if (!isFiniteNumber(viewportHeight) || viewportHeight < 1) return null
  if (!isFiniteNumber(stride) || stride <= 0) return null
  if (!isRecord(range)) return null
  const { first, last } = range
  if (!isPositiveInteger(first) || !isPositiveInteger(last)) return null
  if (first > last || last > count) return null
  return { count, scrollTop, viewportHeight, stride, range: { first, last } }
}
