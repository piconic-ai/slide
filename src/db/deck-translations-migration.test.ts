import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { accounts, deckTranslations, pageTranslations } from './schema'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const previous = '0092_translation_opt_out.sql'
const key = {
  page_hash: 'hash',
  source_lang: 'ja',
  target_lang: 'en',
  version: 'v1',
}

const existingState = async () => ({
  schema: await db.all(sql`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE tbl_name <> 'deck_translations' ORDER BY type, name`),
  accounts: await db.select().from(accounts),
  translations: await db.select().from(pageTranslations),
})
let before: Awaited<ReturnType<typeof existingState>>

beforeAll(async () => {
  await applyMigrations(database, { until: previous })
  await db
    .insert(accounts)
    .values({ user_id: '1', handle: 'alice', created_at: 1 })
  await db.insert(pageTranslations).values({
    ...key,
    outcome: 'translated',
    texts: '["Hello"]',
    created_at: 1,
  })
  before = await existingState()
  await applyMigrations(database, {
    after: previous,
    until: '0093_deck_translations.sql',
  })
})
afterAll(() => platform.dispose())

test('F50-AC265: Given existing translations and accounts, When migration 0093 runs, Then the old schema and rows are unchanged and the new table is empty', async () => {
  expect(await existingState()).toEqual(before)
  expect(await db.select().from(deckTranslations)).toEqual([])
  expect(
    await db.all(
      sql`SELECT name FROM pragma_index_info('deck_translations_key') ORDER BY seqno`,
    ),
  ).toEqual(
    ['page_hash', 'source_lang', 'target_lang', 'version', 'deck_id'].map(
      (name) => ({ name }),
    ),
  )
})

test('F50-AC259: Given a shared translation, When two decks link it, Then only a duplicate link for the same deck is refused', async () => {
  const first = { ...key, deck_id: 'a' }
  await db.insert(deckTranslations).values([first, { ...key, deck_id: 'b' }])
  await expect(db.insert(deckTranslations).values(first)).rejects.toThrow()
  expect(await db.$count(deckTranslations)).toBe(2)
})
