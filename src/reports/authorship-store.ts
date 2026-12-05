import { and, eq, isNull, ne } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { authorshipDisputes, decks, externalSlides } from '../db/schema'

export async function readAuthorshipClaim(
  database: D1Database,
  deckId: string,
  claimant: string,
) {
  return drizzle(database)
    .select({
      code: authorshipDisputes.verification_code,
      status: authorshipDisputes.status,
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
    .where(
      and(
        eq(decks.id, deckId),
        ne(decks.owner_user_id, claimant),
        isNull(decks.deleted_at),
        isNull(externalSlides.released_at),
      ),
    )
    .get()
}

export async function submitAuthorshipClaim(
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
