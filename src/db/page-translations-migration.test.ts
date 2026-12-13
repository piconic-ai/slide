import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { accounts, pageTranslations } from './schema'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const previous = '0089_github_repo_links.sql'

const existingState = async () => ({
  schema: await db.all(sql`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE tbl_name <> 'page_translations' ORDER BY type, name`),
  accounts: await db.select().from(accounts),
})
let before: Awaited<ReturnType<typeof existingState>>

beforeAll(async () => {
  await applyMigrations(database, { until: previous })
  await db
    .insert(accounts)
    .values({ user_id: '1', handle: 'alice', created_at: 1 })
  before = await existingState()
  await applyMigrations(database, {
    after: previous,
    until: '0090_page_translations.sql',
  })
})
afterAll(() => platform.dispose())

const translated = {
  page_hash: 'translated-page',
  source_lang: 'ja',
  target_lang: 'en',
  version: 'v1',
  outcome: 'translated',
  texts: '["Hello"]',
  created_at: 1,
} as const
const insert = (row: typeof pageTranslations.$inferInsert) =>
  db.insert(pageTranslations).values(row)
const stored = (hash: string) =>
  db
    .select()
    .from(pageTranslations)
    .where(eq(pageTranslations.page_hash, hash))
    .orderBy(pageTranslations.version)

test('Given a database at the migration before, When the page_translations migration is applied, Then every existing table, index and account row is as it was', async () => {
  expect(await existingState()).toEqual(before)
})

test('Given the new table, When a translated page with texts and an untranslatable page without texts are inserted, Then both are stored', async () => {
  const unavailable = {
    ...translated,
    page_hash: 'unavailable',
    outcome: 'untranslatable',
    texts: null,
  } as const
  await insert(translated)
  await insert(unavailable)
  expect(await stored(translated.page_hash)).toEqual([translated])
  expect(await stored(unavailable.page_hash)).toEqual([unavailable])
})

test('Given the new table, When a translated page without texts, or an untranslatable page with texts, is inserted, Then it is refused', async () => {
  await expect(
    insert({ ...translated, page_hash: 'missing-texts', texts: null }),
  ).rejects.toThrow()
  await expect(
    insert({
      ...translated,
      page_hash: 'unexpected-texts',
      outcome: 'untranslatable',
    }),
  ).rejects.toThrow()
})

test('F50-AC11: Given a stored page, When the same hash, languages and version are inserted again, Then it is refused as a duplicate', async () => {
  const row = { ...translated, page_hash: 'duplicate' }
  await insert(row)
  await expect(insert({ ...row, created_at: 2 })).rejects.toThrow()
})

test('F50-AC13: Given a stored page, When the same hash and languages are inserted under another version, Then both are stored', async () => {
  const first = { ...translated, page_hash: 'versioned' }
  const second = { ...first, version: 'v2' }
  await insert(first)
  await insert(second)
  expect(await stored(first.page_hash)).toEqual([first, second])
})
