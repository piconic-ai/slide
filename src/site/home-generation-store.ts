import { and, eq, sql, type SQL } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { publicHomeGeneration } from '../db/schema'

/** A key for the public cards; a missing or invalid row cannot identify cacheable HTML. */
export async function readHomeGeneration(database: D1Database) {
  const row = await drizzle(database)
    .select()
    .from(publicHomeGeneration)
    .where(eq(publicHomeGeneration.id, 1))
    .get()
  if (
    !row ||
    !Number.isSafeInteger(row.sequence) ||
    row.sequence < 0 ||
    !/^[0-9a-f]{32}$/.test(row.token)
  )
    return null
  return row.sequence + '-' + row.token
}

/**
 * Moves the generation in the batch of a write, before it, if `changes` holds
 * of what the write will find. No trigger does it for such a write: D1 counts
 * what a trigger writes among the changes of a statement, and the write goes by
 * their number (migration 0094).
 */
export const nextHomeGeneration = (
  db: ReturnType<typeof drizzle>,
  changes: SQL,
) =>
  db
    .update(publicHomeGeneration)
    .set({
      sequence: sql`${publicHomeGeneration.sequence} + 1`,
      token: sql`lower(hex(randomblob(16)))`,
    })
    .where(and(eq(publicHomeGeneration.id, 1), changes))
