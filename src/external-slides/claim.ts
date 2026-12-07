/**
 * An author's registration of a material a community may also list:
 * absent (never registered, or released by deletion), or held with its
 * publication. Pausing a slide unpublishes it again.
 */
export type RegisteredClaim = Readonly<{
  published: boolean
  listable: boolean
}> | null

/**
 * Who answers for the material: the organizer's row, the author's slide, or
 * nobody. Only a published claim replaces the organizer's row (F47-AC20); a
 * draft or paused one leaves it (F47-AC45, F47-AC47), and so does deletion
 * (F47-AC22). A published claim that cannot be shown hides both.
 */
export type ClaimOutcome = 'organizer' | 'author' | 'withheld'

export function claimOutcome(claim: RegisteredClaim): ClaimOutcome {
  if (claim === null || !claim.published) return 'organizer'
  return claim.listable ? 'author' : 'withheld'
}
