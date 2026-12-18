import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { accounts, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { delaying } from '../perf/test-latency'
import { getPlatformProxy } from '../test-platform'
import { findVisibleAuthor } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const author = { handle: 'alice', userId: 'user-alice' }

beforeAll(async () => {
  await applyMigrations(database)
  await db.insert(accounts).values({
    user_id: author.userId,
    handle: author.handle,
    created_at: 100,
  })
})
afterAll(() => platform.dispose())

test('Given an active author, When looking up their handle, Then one D1 statement returns their identity', async () => {
  const zero = { ms: 0, jitterMs: 0 }
  const { env, trips } = delaying(platform.env, {
    delays: { primary: zero, replica: zero, r2: zero },
    seed: 'visible-author',
    wait: () => Promise.resolve(),
    now: () => 0,
  })
  expect(await findVisibleAuthor(env.DB, author.handle)).toEqual(author)
  expect(trips).toHaveLength(1)
  expect(trips[0]?.sqls).toHaveLength(1)
})

test.each(['unknown', '', '@alice', 'Alice'])(
  'Given an unknown or invalid handle %j, When looking it up, Then no author is visible',
  async (handle) => {
    expect(await findVisibleAuthor(database, handle)).toBeNull()
  },
)

test('Given a suspended author, When the suspension is lifted, Then the author becomes visible again', async () => {
  await db.insert(suspensions).values({
    user_id: author.userId,
    reason: 'fake sign-in page',
    suspended_at: 300,
    suspended_by: 'op@example.com',
  })
  expect(await findVisibleAuthor(database, author.handle)).toBeNull()
  await db.delete(suspensions).where(eq(suspensions.user_id, author.userId))
  expect(await findVisibleAuthor(database, author.handle)).toEqual(author)
})
