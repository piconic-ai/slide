import { z } from 'zod'
import type { Lang } from '../site/i18n'

export type TranslationAnswer =
  | Readonly<{ kind: 'translated'; texts: readonly string[] }>
  /** The page is in the reader's language already, or in neither Japanese nor English. */
  | Readonly<{ kind: 'untranslatable' }>
  | Readonly<{
      kind: 'failed'
      reason: 'not-json' | 'wrong-shape' | 'wrong-count'
    }>

const answerSchema = z.object({
  source: z.enum(['ja', 'en', 'other']),
  texts: z.array(z.string()),
})

export function parseTranslationAnswer(
  raw: string,
  expected: Readonly<{ count: number; target: Lang }>,
): TranslationAnswer {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) return { kind: 'failed', reason: 'not-json' }

  let value: unknown
  try {
    value = JSON.parse(raw.slice(start, end + 1))
  } catch {
    return { kind: 'failed', reason: 'not-json' }
  }

  const result = answerSchema.safeParse(value)
  if (!result.success) return { kind: 'failed', reason: 'wrong-shape' }

  const { source, texts } = result.data
  if (source === 'other' || source === expected.target)
    return { kind: 'untranslatable' }
  if (texts.length !== expected.count)
    return { kind: 'failed', reason: 'wrong-count' }
  if (texts.some((text) => text.trim() === ''))
    return { kind: 'failed', reason: 'wrong-shape' }
  return { kind: 'translated', texts }
}
