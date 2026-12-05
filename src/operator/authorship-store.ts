import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  accounts,
  authorshipDisputes,
  decks,
  externalSlides,
} from '../db/schema'
import { deletionSteps } from '../decks/deletion-store'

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
        isNull(decks.deleted_at),
        isNull(externalSlides.released_at),
      ),
    )
    .orderBy(asc(authorshipDisputes.created_at), asc(authorshipDisputes.id))
    .all()
}

export type AuthorshipDispute = Awaited<
  ReturnType<typeof listAuthorshipDisputes>
>[number]

export async function decideAuthorshipDispute(
  database: D1Database,
  id: string,
  decision: 'accepted' | 'rejected',
  now: number,
) {
  const db = drizzle(database)
  const activeDecks = db
    .select({ id: decks.id })
    .from(decks)
    .innerJoin(externalSlides, eq(externalSlides.deck_id, decks.id))
    .where(and(isNull(decks.deleted_at), isNull(externalSlides.released_at)))
  const record = db
    .update(authorshipDisputes)
    .set({ status: decision })
    .where(
      and(
        eq(authorshipDisputes.id, id),
        eq(authorshipDisputes.status, 'pending'),
        inArray(authorshipDisputes.deck_id, activeDecks),
      ),
    )
  if (decision === 'rejected') return (await record).meta.changes === 1
  const acceptedDeck = db
    .select({ id: authorshipDisputes.deck_id })
    .from(authorshipDisputes)
    .where(
      and(
        eq(authorshipDisputes.id, id),
        eq(authorshipDisputes.status, 'accepted'),
      ),
    )
  const [updated] = await db.batch([
    record,
    ...deletionSteps(db, inArray(decks.id, acceptedDeck), now),
  ])
  return updated.meta.changes === 1
}
