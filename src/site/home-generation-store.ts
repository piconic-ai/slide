import { eq } from 'drizzle-orm'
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
