import type { ReadingWindowInput, readingWindow } from './reading-window'
import type {
  TranslationChoice,
  TranslationChoiceEvent,
} from './translation-choice'

export const TRANSLATION_SHOWN_EVENT = 'viewer-translation-shown'
export const TRANSLATION_ORIGINAL_EVENT = 'viewer-translation-original'
/** A page of other slides in the article is in the reader's language (F50-AC296). */
export const TRANSLATED_PAGE_EVENT = 'viewer-translated-page'
/** Something else around the slides is in the reader's language now (F50-AC314). */
export const TRANSLATED_AROUND_EVENT = 'viewer-translated-around'
export const READING_TRANSLATION_SYNC_EVENT = 'reading-translation-sync'
export const READING_TRANSLATION_STATE_EVENT = 'reading-translation-state'
export const READING_TRANSLATION_REQUEST_EVENT = 'reading-translation-request'
export const READING_TRANSLATION_POSITION_EVENT = 'reading-translation-position'
export const READING_TRANSLATION_CLOSED_EVENT = 'reading-translation-closed'

export type ReadingTranslationPosition = ReadingWindowInput & {
  range: NonNullable<ReturnType<typeof readingWindow>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isChoiceKind(value: unknown): value is TranslationChoice['kind'] {
  return (
    value === 'auto-unseen' || value === 'auto-seen' || value === 'original'
  )
}

export function parseTranslationChoiceDetail(
  detail: unknown,
): TranslationChoice | null {
  if (!isRecord(detail)) return null
  const { kind } = detail
  return isChoiceKind(kind) ? { kind } : null
}

export function parseTranslationStateDetail(
  detail: unknown,
): { choice: TranslationChoice; readingShown: boolean } | null {
  if (!isRecord(detail)) return null
  const choice = parseTranslationChoiceDetail(detail)
  return choice ? { choice, readingShown: detail.readingShown === true } : null
}

export function parseTranslationRequestDetail(
  detail: unknown,
): TranslationChoiceEvent | null {
  if (!isRecord(detail)) return null
  const { kind } = detail
  return kind === 'auto' || kind === 'original' ? { kind } : null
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
