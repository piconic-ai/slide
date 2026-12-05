import { and, eq, isNull, isNotNull, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decks, externalSlides } from '../db/schema'
import { notHidden } from '../publication/takedown-store'

/** Change the public timestamp and the owner form revision together. */
export async function setExternalPublication(
  database: D1Database,
  input: {
    deckId: string
    owner: string
    publish: boolean
    revision: number
    now: number
  },
) {
  const db = drizzle(database)
  const { deckId, owner, publish, revision, now } = input
  const change = crypto.randomUUID()
  const active = and(
    eq(externalSlides.deck_id, deckId),
    isNull(externalSlides.released_at),
  )
  const needsChange = publish
    ? isNull(externalSlides.published_at)
    : isNotNull(externalSlides.published_at)
  const [updated] = await db.batch([
    db
      .update(decks)
      .set({
        revision: sql`${decks.revision} + 1`,
        change_id: change,
        first_published_at: publish
          ? sql`coalesce(${decks.first_published_at}, ${now})`
          : undefined,
      })
      .where(
        and(
          eq(decks.id, deckId),
          eq(decks.owner_user_id, owner),
          eq(decks.revision, revision),
          isNull(decks.deleted_at),
          notHidden,
          sql`EXISTS (SELECT 1 FROM ${externalSlides} WHERE ${active} AND ${needsChange})`,
        ),
      ),
    db
      .update(externalSlides)
      .set({ published_at: publish ? now : null })
      .where(
        and(
          active,
          sql`EXISTS (SELECT 1 FROM ${decks} WHERE ${decks.id} = ${deckId} AND ${decks.change_id} = ${change})`,
        ),
      ),
  ])
  if (updated.meta.changes) return 'applied'
  const row = await db
    .select({
      hidden: decks.hidden_at,
      published: externalSlides.published_at,
    })
    .from(decks)
    .innerJoin(externalSlides, eq(externalSlides.deck_id, decks.id))
    .where(
      and(active, eq(decks.owner_user_id, owner), isNull(decks.deleted_at)),
    )
    .get()
  if (!row) return 'not_found'
  if (row.hidden !== null) return 'hidden'
  return (row.published !== null) === publish ? 'unchanged' : 'conflict'
}
