import {
  pageOfMessage,
  saysTranslated,
  type Pending,
} from '../share/viewer-translation'
import type { PageTranslation } from '../translations/translate-page'

export type ShotTranslation =
  | Extract<PageTranslation, { kind: 'translated' }>
  | { kind: 'not-needed' }
  | { kind: 'unavailable' }

export function shotTranslation(result: PageTranslation): ShotTranslation {
  if (result.kind === 'translated') return result
  return result.reason === 'language'
    ? { kind: 'not-needed' }
    : { kind: 'unavailable' }
}

export type Application = 'applying' | 'checking' | 'ready' | 'unavailable'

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
