import { routeOf } from '@/zero/shared'
import {
  ownershipDisputePath,
  parseAvailableAt,
  registrationNotice,
  type RegistrationNotice,
} from '../external-slides/notice'
import type { CheckOutcome } from './authorship-check-api'

/** Why a found code could not switch the registration; nothing changed. */
type Refusal = Exclude<RegistrationNotice, 'claimed' | 'not_allowed'>

/** What the dispute page says about the last check (F47-AC54 to F47-AC56). */
export type CheckResult =
  | { kind: 'missing' }
  | { kind: 'wait' }
  | { kind: 'refused'; reason: Refusal; availableAt?: number }

/** The last check's result from the dispute page's address; null without one. */
export function parseCheckResult(
  result: string | undefined,
  available: string | undefined,
): CheckResult | null {
  if (result === 'missing' || result === 'wait') return { kind: result }
  const reason = registrationNotice.safeParse(result)
  if (
    !reason.success ||
    reason.data === 'claimed' ||
    reason.data === 'not_allowed'
  )
    return null
  const availableAt = parseAvailableAt(available)
  return availableAt === undefined
    ? { kind: 'refused', reason: reason.data }
    : { kind: 'refused', reason: reason.data, availableAt }
}

/** Where a check leads the claimant, by what it came to. */
export function checkOutcomePath(deckId: string, outcome: CheckOutcome) {
  const params = { deck: deckId }
  switch (outcome.kind) {
    case 'switched':
      return routeOf('GET /my/slides/:deck', {
        params: { deck: outcome.slug },
        query: { authorship: 'verified' },
      })
    case 'missing':
    case 'wait':
      return routeOf('GET /reports/authorship/:deck', {
        params,
        query: { result: outcome.kind },
      })
    case 'unavailable':
      return ownershipDisputePath(deckId)
    case 'refused': {
      const query: Record<string, string> = {
        result: outcome.registration.kind,
      }
      if (
        outcome.registration.kind === 'new_author_limit' &&
        outcome.registration.availableAt !== null
      )
        query.available = String(outcome.registration.availableAt)
      return routeOf('GET /reports/authorship/:deck', { params, query })
    }
  }
}
