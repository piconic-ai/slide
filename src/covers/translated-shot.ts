import {
  pageOfMessage,
  saysTranslated,
  type Pending,
} from '../share/viewer-translation'
import type { Lang } from '../site/i18n'
import { worthAsking } from '../translations/source-language'
import type { PageTranslation } from '../translations/translate-page'
import type { FrameResult } from './shot-frame'

export type ShotTranslation =
  | Extract<PageTranslation, { kind: 'translated' }>
  | { kind: 'not-needed'; reason: 'same-language' | 'other-language' }
  | { kind: 'unavailable'; reason: 'limit' | 'failed' }

export type TranslatedShotResult = { total?: number } & (
  | { kind: 'shot'; bytes: Uint8Array<ArrayBuffer> }
  | Exclude<FrameResult, { kind: 'texts' }>
  | Exclude<ShotTranslation, { kind: 'translated' }>
)

export function shotTranslation(
  result: PageTranslation,
  sentences: readonly string[],
  language: Lang,
): ShotTranslation {
  if (result.kind === 'translated') return result
  if (result.reason !== 'language')
    return { kind: 'unavailable', reason: result.reason }
  // Stored and fresh model refusals carry no source language.
  return {
    kind: 'not-needed',
    reason: worthAsking(sentences, language)
      ? 'other-language'
      : 'same-language',
  }
}

type Application = 'applying' | 'checking' | 'ready' | 'unavailable'

export function afterReply(
  state: Application,
  pending: Pending & { origin: string },
  reply: { fromFrame: boolean; origin: string; data: unknown },
): Application {
  if (state === 'ready' || state === 'unavailable') return state
  if (!reply.fromFrame || reply.origin !== pending.origin) return state
  const page = pageOfMessage(reply.data)
  if (page !== null && page !== pending.page) return 'unavailable'
  if (state === 'checking') return page === pending.page ? 'ready' : state
  return saysTranslated(reply.data, pending) ? 'checking' : state
}
