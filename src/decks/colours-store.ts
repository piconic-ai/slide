import { and, eq, isNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks } from '../db/schema'
import { nextHomeGeneration } from '../site/home-generation-store'
import { deckColours } from './chosen-colours'
import type { SlideColours } from './slide-colours'

/**
 * Keeps the pair an author chose for their own deck. The top page shows it, so
 * what the cache has of that page is out of date with the same write
 * (docs/dev/home-generation.md), unless the deck had the pair already.
 */
export async function chooseColours(
  database: D1Database,
  { deckId, owner, colours }: Choice,
) {
  const db = drizzle(database)
  await db.batch([
    db
      .update(decks)
      .set({ colours })
      .where(
        and(
          eq(decks.id, deckId),
          eq(decks.owner_user_id, owner),
          isNull(decks.deleted_at),
          sql`${decks.colours} IS NOT ${colours}`,
        ),
      ),
    nextHomeGeneration(db),
  ])
}

type Choice = Readonly<{ deckId: string; owner: string; colours: SlideColours }>

/** The pair a deck has now; null when there is no such deck. */
export async function readColours(database: D1Database, deckId: string) {
  const row = await drizzle(database)
    .select({ id: decks.id, colours: decks.colours })
    .from(decks)
    .where(eq(decks.id, deckId))
    .get()
  return row ? deckColours(row) : null
}
