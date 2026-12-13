import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { accounts, translationUsage } from './schema'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const previous = '0090_page_translations.sql'

const existingState = async () => ({
  schema: await db.all(sql`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE tbl_name <> 'translation_usage' ORDER BY type, name`),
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
    until: '0091_translation_usage.sql',
  })
})
afterAll(() => platform.dispose())

test('Given a database at the migration before, When the translation_usage migration is applied, Then every existing table, index and account row is as it was', async () => {
  expect(await existingState()).toEqual(before)
})

test('Given the new table, When two pages of one author are recorded, Then both rows are kept, with ids in the order recorded', async () => {
  const first = { owner_user_id: 'author', chars: 10, created_at: 1 }
  const second = { ...first, chars: 20 }
  await db.insert(translationUsage).values(first)
  await db.insert(translationUsage).values(second)
  expect(
    await db.select().from(translationUsage).orderBy(translationUsage.id),
  ).toEqual([
    { ...first, id: 1 },
    { ...second, id: 2 },
  ])
})

test('Given the new table, When its indexes are listed, Then one is on the time and one on the author and the time', async () => {
  const columns =
    await db.all(sql`SELECT idx.name AS index_name, col.name AS column_name
    FROM pragma_index_list('translation_usage') AS idx
    JOIN pragma_index_info(idx.name) AS col
    ORDER BY idx.name, col.seqno`)
  expect(columns).toEqual([
    { index_name: 'translation_usage_owner', column_name: 'owner_user_id' },
    { index_name: 'translation_usage_owner', column_name: 'created_at' },
    { index_name: 'translation_usage_recent', column_name: 'created_at' },
  ])
})
