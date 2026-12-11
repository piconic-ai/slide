import { serviceOrigins } from '../site/service-origins'
import { discoverExternalPage } from '../communities/external-oembed-client'
import { takeOverSource } from '../external-slides/registration-api'
import { codeInDescriptions, nextCheckAt } from './authorship-check'
import {
  readCheckTarget,
  readLastCheckedAt,
  takeCheckSlot,
} from './authorship-store'

type TakenOver = Awaited<ReturnType<typeof takeOverSource>>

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
  /** The code was found, but the claimant may not register now; nothing changed. */
  | {
      kind: 'refused'
      registration: Exclude<TakenOver, { kind: 'created' | 'unavailable' }>
    }

/**
 * Reads the disputed document's page now and, when one of its descriptions
 * holds the claimant's code, deletes the earlier registration and registers
 * the document as the claimant's draft (F47-AC58, F47-AC54). The earlier
 * registrant is not told. When the claimant may not register now, nothing
 * is deleted and the dispute stays open. The caller has authenticated the claimant and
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
  const page = await discoverExternalPage(target.source, serviceOrigins(env))
  if (!page || !codeInDescriptions(page.descriptions, target.code))
    return { kind: 'missing' }
  // Deleting the earlier registration and drafting the claimant's happen
  // together or not at all (F47-AC54).
  const registered = await takeOverSource(env, claimant, target.source, {
    disputeId: target.id,
    page,
  })
  switch (registered.kind) {
    case 'created':
      return { kind: 'switched', slug: registered.slug }
    case 'unavailable':
      return { kind: 'unavailable' }
    default:
      return { kind: 'refused', registration: registered }
  }
}
