import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { OWNER_ID, seedDeck } from '../publication/test-support'
import { readQuotaUsage, releaseEmptySlides } from '../uploads/start-store'
import { decks, externalSlides } from './schema'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
beforeAll(() => applyMigrations(database))
afterAll(() => platform.dispose())

test('F47-AC4, F47-AC7, F47-AC22: Given a claimed URL, When uploads clean up and the author later deletes the slide, Then only deletion frees the claim and the start still counts', async () => {
  await seedDeck(database, 'original')
  const source = {
    source_url: 'http://www.example.org/talk',
    normalized_url: 'https://example.org/talk',
    title: 'Talk',
  }
  await db.insert(externalSlides).values({ deck_id: 'original', ...source })
  expect(await releaseEmptySlides(db, OWNER_ID, 10)).toBe(0)
  await seedDeck(database, 'replacement', 'other-owner')
  const replacement = { deck_id: 'replacement', ...source }
  await expect(db.insert(externalSlides).values(replacement)).rejects.toThrow()
  await db.update(decks).set({ deleted_at: 20 }).where(eq(decks.id, 'original'))
  await db.insert(externalSlides).values(replacement)
  expect((await readQuotaUsage(db, OWNER_ID, 21)).startsInWindow).toBe(1)
  expect((await readQuotaUsage(db, 'other-owner', 21)).startsInWindow).toBe(1)
})
