import {
  type SQL,
  and,
  eq,
  gt,
  inArray,
  isNull,
  max,
  ne,
  notExists,
} from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { authorshipDisputes, decks, externalSlides } from '../db/schema'
import { deletionSteps } from '../decks/deletion-store'
import { CHECK_INTERVAL_SECONDS } from './authorship-check'

/** A registration someone other than its owner may still dispute. */
const disputable = (deckId: string, claimant: string) =>
  and(
    eq(decks.id, deckId),
    ne(decks.owner_user_id, claimant),
    isNull(decks.deleted_at),
    isNull(externalSlides.released_at),
  )

/** When the person last had a source page read, across all their disputes. */
export async function readLastCheckedAt(
  database: D1Database,
  claimant: string,
) {
  const row = await drizzle(database)
    .select({ at: max(authorshipDisputes.checked_at) })
    .from(authorshipDisputes)
    .where(eq(authorshipDisputes.claimant_user_id, claimant))
    .get()
  return row?.at ?? null
}

/**
 * The claimant's dispute of a registration they may dispute, with no code
 * fields while they have none. Undefined when the registration is theirs,
 * gone, or unknown. Reading records nothing (F47-AC51).
 */
export async function readAuthorshipClaim(
  database: D1Database,
  deckId: string,
  claimant: string,
) {
  return drizzle(database)
    .select({
      code: authorshipDisputes.verification_code,
      status: authorshipDisputes.status,
      issuedAt: authorshipDisputes.created_at,
      requestedAt: authorshipDisputes.requested_at,
    })
    .from(externalSlides)
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .leftJoin(
      authorshipDisputes,
      and(
        eq(authorshipDisputes.deck_id, decks.id),
        eq(authorshipDisputes.claimant_user_id, claimant),
      ),
    )
    .where(disputable(deckId, claimant))
    .get()
}

/**
 * Issues the claimant's one code for the registration (F47-AC52). Issuing
 * again keeps the first code. Nothing is issued for a suspended claimant or
 * a registration they may not dispute.
 */
export async function issueAuthorshipCode(
  database: D1Database,
  deckId: string,
  claimant: string,
  now: number,
) {
  // Guard the insert itself against deletion and concurrent submissions.
  await database
    .prepare(`
    INSERT INTO authorship_disputes(id, deck_id, claimant_user_id, verification_code, created_at)
    SELECT ?, d.id, ?, ?, ? FROM decks d JOIN external_slides e ON e.deck_id=d.id
    WHERE d.id=? AND d.owner_user_id<>? AND d.deleted_at IS NULL AND e.released_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM suspensions WHERE user_id=?)
    ON CONFLICT(deck_id, claimant_user_id) DO NOTHING
  `)
    .bind(
      crypto.randomUUID(),
      claimant,
      'slide-' + crypto.randomUUID(),
      now,
      deckId,
      claimant,
      claimant,
    )
    .run()
  return readAuthorshipClaim(database, deckId, claimant)
}

/**
 * What a check of the claimant's open dispute needs: its code and the
 * document address, which never reaches the claimant's page. Undefined
 * without an open dispute of a registration they may dispute.
 */
export async function readCheckTarget(
  database: D1Database,
  deckId: string,
  claimant: string,
) {
  return drizzle(database)
    .select({
      id: authorshipDisputes.id,
      code: authorshipDisputes.verification_code,
      source: externalSlides.source_url,
    })
    .from(authorshipDisputes)
    .innerJoin(
      externalSlides,
      eq(externalSlides.deck_id, authorshipDisputes.deck_id),
    )
    .innerJoin(decks, eq(decks.id, externalSlides.deck_id))
    .where(
      and(
        eq(authorshipDisputes.claimant_user_id, claimant),
        eq(authorshipDisputes.status, 'pending'),
        disputable(deckId, claimant),
      ),
    )
    .get()
}

/**
 * Records a read of a source page for the claimant, unless they had one
 * within the interval (F47-AC56). The condition is part of the write, so
 * two checks at once cannot both read.
 */
export async function takeCheckSlot(
  database: D1Database,
  disputeId: string,
  claimant: string,
  now: number,
) {
  const db = drizzle(database)
  const recent = db
    .select({ id: authorshipDisputes.id })
    .from(authorshipDisputes)
    .where(
      and(
        eq(authorshipDisputes.claimant_user_id, claimant),
        gt(authorshipDisputes.checked_at, now - CHECK_INTERVAL_SECONDS),
      ),
    )
  const result = await db
    .update(authorshipDisputes)
    .set({ checked_at: now })
    .where(
      and(
        eq(authorshipDisputes.id, disputeId),
        eq(authorshipDisputes.claimant_user_id, claimant),
        notExists(recent),
      ),
    )
    .run()
  return result.meta.changes === 1
}

/**
 * The statements that accept the disputes matching `condition` while their
 * registration is still in place, and delete that registration with its
 * article and related links. The other claims of it close with it.
 */
export function acceptanceSteps(
  db: DrizzleD1Database,
  condition: SQL,
  now: number,
) {
  const activeDecks = db
    .select({ id: decks.id })
    .from(decks)
    .innerJoin(externalSlides, eq(externalSlides.deck_id, decks.id))
    .where(and(isNull(decks.deleted_at), isNull(externalSlides.released_at)))
  const acceptedDecks = db
    .select({ id: authorshipDisputes.deck_id })
    .from(authorshipDisputes)
    .where(and(condition, eq(authorshipDisputes.status, 'accepted')))
  return [
    db
      .update(authorshipDisputes)
      .set({ status: 'accepted' })
      .where(
        and(
          condition,
          eq(authorshipDisputes.status, 'pending'),
          inArray(authorshipDisputes.deck_id, activeDecks),
        ),
      ),
    ...deletionSteps(db, inArray(decks.id, acceptedDecks), now),
  ] as const
}

/**
 * Accepts the claimant's dispute their code proved (F47-AC54): the earlier
 * registration is deleted at once. False when it was decided or deleted
 * meanwhile.
 */
export async function acceptVerifiedClaim(
  database: D1Database,
  disputeId: string,
  now: number,
) {
  const db = drizzle(database)
  const [accepted] = await db.batch(
    acceptanceSteps(db, eq(authorshipDisputes.id, disputeId), now),
  )
  return accepted.meta.changes === 1
}

/** Asks the operator to check the claimant's open dispute (F47-AC55). */
export async function requestOperatorCheck(
  database: D1Database,
  deckId: string,
  claimant: string,
  now: number,
) {
  const target = await readCheckTarget(database, deckId, claimant)
  if (!target) return false
  const result = await drizzle(database)
    .update(authorshipDisputes)
    .set({ requested_at: now })
    .where(
      and(
        eq(authorshipDisputes.id, target.id),
        eq(authorshipDisputes.status, 'pending'),
        isNull(authorshipDisputes.requested_at),
      ),
    )
    .run()
  return result.meta.changes === 1
}
