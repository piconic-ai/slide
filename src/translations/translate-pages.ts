import type { Lang } from '../site/i18n'
import { sourceLangFor } from './page-key'
import type { StreamPage } from './stream-caps'
import type { StreamEvent } from './stream-events'
import type { PageTranslation } from './translate-page'

export type PageOutcome =
  | Readonly<{
      page: number
      kind: 'translated'
      source: Lang
      texts: readonly string[]
    }>
  /** Already in the reader's language, or neither Japanese nor English. */
  | Readonly<{ page: number; kind: 'skipped'; source?: Lang | 'other' }>
  /** Only a budget refusal is a limit. */
  | Readonly<{ page: number; kind: 'failed'; reason: 'limit' | 'failed' }>

export function outcomeOf(
  { page, sentences }: StreamPage,
  target: Lang,
  result: PageTranslation,
): PageOutcome {
  if (result.kind === 'untranslated') {
    if (result.reason === 'language') return { page, kind: 'skipped' }
    return { page, kind: 'failed', reason: result.reason }
  }
  // Stored translations bypass the model answer's count and blank checks.
  if (
    result.texts.length !== sentences.length ||
    result.texts.some((text) => text.trim() === '')
  )
    return { page, kind: 'failed', reason: 'failed' }
  return {
    page,
    kind: 'translated',
    source: sourceLangFor(target),
    texts: result.texts,
  }
}

/** What the reader is told: the reason of a failure stays inside. */
export function eventOf(outcome: PageOutcome): StreamEvent {
  const { page } = outcome
  switch (outcome.kind) {
    case 'translated':
      return {
        event: 'page',
        page,
        status: 'translated',
        source: outcome.source,
        texts: outcome.texts,
      }
    case 'skipped':
      return outcome.source === undefined
        ? { event: 'page', page, status: 'skipped' }
        : { event: 'page', page, status: 'skipped', source: outcome.source }
    case 'failed':
      return { event: 'page', page, status: 'failed' }
  }
}
