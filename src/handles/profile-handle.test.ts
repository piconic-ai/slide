import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { counting } from '../cost/test-counting'
import { accounts, handles, releasedHandles, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { resetTables, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { handleSchema } from '../share/handle'
import { getPlatformProxy } from '../test-platform'
import { resolveHandle, resolveProfileHandle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const alice = handleSchema.parse('alice')
const author = { kind: 'author', userId: 'a' }

beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetTables(database)
  await db.insert(handles).values([
    { handle: alice, owner_kind: 'person', owner_id: 'a', created_at: 1 },
    { handle: 'empty', owner_kind: 'person', owner_id: 'b', created_at: 1 },
    { handle: 'club', owner_kind: 'community', owner_id: 'c', created_at: 1 },
  ])
  await db
    .insert(accounts)
    .values({ user_id: 'a', handle: alice, created_at: 1 })
  await db.insert(releasedHandles).values({
    handle: 'old',
    released_at: 2,
    moved_to_kind: 'person',
    moved_to_id: 'a',
  })
})
afterAll(() => platform.dispose())

test('Given a person with an account, When resolving the profile, Then one query returns the author', async () => {
  const counted = counting(env)
  try {
    expect(await resolveProfileHandle(counted.env.DB, alice)).toEqual(author)
    expect(counted.usage.d1Queries).toBe(1)
  } finally {
    counted.restore()
  }
})

test('Given a person without an account, When resolving the profile, Then it is hidden', async () => {
  expect(
    await resolveProfileHandle(database, handleSchema.parse('empty')),
  ).toEqual({ kind: 'hidden' })
})

test('Given a suspended person, When the suspension ends, Then the hidden profile resolves to the author again', async () => {
  await db.insert(suspensions).values({
    user_id: 'a',
    reason: 'review',
    suspended_at: 3,
    suspended_by: 'op',
  })
  expect(await resolveProfileHandle(database, alice)).toEqual({
    kind: 'hidden',
  })
  await db.delete(suspensions)
  expect(await resolveProfileHandle(database, alice)).toEqual(author)
})

test.each([
  ['club', { kind: 'community', communityId: 'c' }],
  ['old', { kind: 'moved', handle: alice }],
  ['unknown', { kind: 'none' }],
] as const)(
  'Given %s has no current person holder, When resolving the profile, Then one statement returns the same destination without reading extra rows',
  async (name, expected) => {
    const handle = handleSchema.parse(name)
    // The accounts trigger gives any handle with an account a person holder,
    // so these handles cannot have accounts: the lookup must read no more
    // rows than resolveHandle does.
    const counted = counting(env)
    try {
      await resolveHandle(counted.env.DB, handle)
      const baseline = counted.usage.d1RowsRead
      counted.reset()
      let prepared = 0
      const observed = new Proxy(counted.env.DB, {
        get(target, key) {
          if (key === 'prepare')
            return (sql: string) => {
              prepared++
              return target.prepare(sql)
            }
          return Reflect.get(target, key)
        },
      })
      expect(await resolveProfileHandle(observed, handle)).toEqual(expected)
      expect(prepared).toBe(1)
      expect(counted.usage.d1RowsRead).toBe(baseline)
    } finally {
      counted.restore()
    }
  },
)

test('Given a moved handle, When opening its profile, Then a 301 points to the current handle', async () => {
  const response = await server.fetch(new Request(TEST_ORIGIN + '/@old'), env)
  expect(response.status).toBe(301)
  expect(response.headers.get('location')).toBe('/@alice')
})
