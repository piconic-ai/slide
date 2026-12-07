import {
  ownershipDisputePath,
  registrationNoticePath,
} from '../external-slides/notice'
import type { CheckOutcome } from './authorship-check-api'

/** What the dispute page says about the last check (F47-AC55, F47-AC56). */
export type CheckResult = 'missing' | 'wait'

export const parseCheckResult = (value: string | undefined) =>
  value === 'missing' || value === 'wait' ? value : null

/** Where a check leads the claimant, by what it came to. */
export function checkOutcomePath(deckId: string, outcome: CheckOutcome) {
  switch (outcome.kind) {
    case 'switched':
      return `/my/slides/${outcome.slug}?authorship=verified`
    case 'missing':
    case 'wait':
      return ownershipDisputePath(deckId) + '?result=' + outcome.kind
    case 'unavailable':
      return ownershipDisputePath(deckId)
    case 'refused':
      return registrationNoticePath(outcome.registration)
  }
}
