import { discoverExternalPage } from '../communities/external-oembed-client'
import { registerSource } from '../external-slides/registration-api'
import { codeInDescriptions, nextCheckAt } from './authorship-check'
import {
  acceptVerifiedClaim,
  readCheckTarget,
  readLastCheckedAt,
  takeCheckSlot,
} from './authorship-store'

type Registered = Awaited<ReturnType<typeof registerSource>>

/** What a check of a claimant's code came to. */
export type CheckOutcome =
  /** The code was found: the claimant's own draft replaced the registration. */
  | { kind: 'switched'; slug: string }
  /** The page was read and its descriptions do not hold the code. */
  | { kind: 'missing' }
  /** The claimant read a page within the last minute (F47-AC56). */
  | { kind: 'wait'; availableAt: number }
  /** No open dispute of a registration the claimant may dispute. */
  | { kind: 'unavailable' }
  /** The code was found and the registration deleted, but the claimant's own was refused. */
  | {
      kind: 'refused'
      registration: Exclude<Registered, { kind: 'created' | 'existing' }>
    }

/**
 * Reads the disputed document's page now and, when one of its descriptions
 * holds the claimant's code, deletes the earlier registration and registers
 * the document as the claimant's draft (F47-AC53, F47-AC54). The earlier
 * registrant is not told. The caller has authenticated the claimant and
 * checked suspension.
 */
export async function checkAuthorship(
  env: Env,
  deckId: string,
  claimant: string,
): Promise<CheckOutcome> {
  const target = await readCheckTarget(env.DB, deckId, claimant)
  if (!target) return { kind: 'unavailable' }
  const now = Math.floor(Date.now() / 1000)
  if (!(await takeCheckSlot(env.DB, target.id, claimant, now)))
    return {
      kind: 'wait',
      availableAt: nextCheckAt(await readLastCheckedAt(env.DB, claimant), now),
    }
  const page = await discoverExternalPage(
    target.source,
    env.PUBLIC_ORIGIN,
    env.CONTENT_ORIGIN,
  )
  if (!page || !codeInDescriptions(page.descriptions, target.code))
    return { kind: 'missing' }
  if (!(await acceptVerifiedClaim(env.DB, target.id, now)))
    return { kind: 'unavailable' }
  // The page just read gives the draft its title and description (F47-AC39).
  const registered = await registerSource(env, claimant, target.source, {
    page,
  })
  return registered.kind === 'created' || registered.kind === 'existing'
    ? { kind: 'switched', slug: registered.slug }
    : { kind: 'refused', registration: registered }
}
