import { z } from 'zod'
import type { ReadingWindowInput, readingWindow } from './reading-window'

export const TRANSLATION_SHOWN_EVENT = 'viewer-translation-shown'
export const TRANSLATION_ORIGINAL_EVENT = 'viewer-translation-original'
export const READING_TRANSLATION_POSITION_EVENT = 'reading-translation-position'
export const READING_TRANSLATION_CLOSED_EVENT = 'reading-translation-closed'

export type ReadingTranslationPosition = ReadingWindowInput & {
  range: NonNullable<ReturnType<typeof readingWindow>>
}

const position = z
  .object({
    count: z.int().positive(),
    scrollTop: z.number(),
    viewportHeight: z.number().min(1),
    stride: z.number().positive(),
    range: z.object({ first: z.int().positive(), last: z.int().positive() }),
  })
  .refine(
    ({ count, range }) => range.first <= range.last && range.last <= count,
  )

export function parseReadingTranslationPosition(
  detail: unknown,
): ReadingTranslationPosition | null {
  const result = position.safeParse(detail)
  return result.success ? result.data : null
}
