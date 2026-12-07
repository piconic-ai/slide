import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  accounts,
  authorshipDisputes,
  decks,
  externalSlides,
} from '../db/schema'
import { acceptanceSteps } from '../reports/authorship-store'

export async function listAuthorshipDisputes(database: D1Database) {
  const claimant = alias(accounts, 'claimant')
  return drizzle(database)
    .select({
      id: authorshipDisputes.id,
      source: externalSlides.source_url,
      owner: accounts.handle,
      claimant: claimant.handle,
      code: authorshipDisputes.verification_code,
    })
    .from(authorshipDisputes)
    .innerJoin(
      externalSlides,
      eq(externalSlides.deck_id, authorshipDisputes.deck_id),
    )
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .innerJoin(accounts, eq(accounts.user_id, decks.owner_user_id))
    .innerJoin(
      claimant,
      eq(claimant.user_id, authorshipDisputes.claimant_user_id),
    )
    .where(
      and(
        eq(authorshipDisputes.status, 'pending'),
        // Only disputes the claimant asked the operator to check (F47-AC55).
        isNotNull(authorshipDisputes.requested_at),
        isNull(decks.deleted_at),
        isNull(externalSlides.released_at),
      ),
    )
    .orderBy(asc(authorshipDisputes.requested_at), asc(authorshipDisputes.id))
    .all()
}

export type AuthorshipDispute = Awaited<
  ReturnType<typeof listAuthorshipDisputes>
>[number]

/**
 * Records the operator's decision on a dispute the claimant asked them to
 * check (F47-AC25, F47-AC26). Accepting deletes the earlier registration.
 * False when it was decided, withdrawn by deletion, or never asked for.
 */
export async function decideAuthorshipDispute(
  database: D1Database,
  id: string,
  decision: 'accepted' | 'rejected',
  now: number,
) {
  const db = drizzle(database)
  const requested = and(
    eq(authorshipDisputes.id, id),
    isNotNull(authorshipDisputes.requested_at),
  )!
  if (decision === 'accepted') {
    const [accepted] = await db.batch(acceptanceSteps(db, requested, now))
    return accepted.meta.changes === 1
  }
  const activeDecks = db
    .select({ id: decks.id })
    .from(decks)
    .innerJoin(externalSlides, eq(externalSlides.deck_id, decks.id))
    .where(and(isNull(decks.deleted_at), isNull(externalSlides.released_at)))
  const result = await db
    .update(authorshipDisputes)
    .set({ status: 'rejected' })
    .where(
      and(
        requested,
        eq(authorshipDisputes.status, 'pending'),
        inArray(authorshipDisputes.deck_id, activeDecks),
      ),
    )
  return result.meta.changes === 1
}
