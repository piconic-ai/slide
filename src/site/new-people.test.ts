import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { followCommunity } from '../communities/follow-store'
import {
  resetCommunities,
  seedCommunity,
} from '../communities/test-communities'
import { accounts, blocks, follows, mutes, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { follow } from '../follows/store'
import {
  OWNER_ID,
  resetTables,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

// Whom, and which communities, the top page names to a reader, in what order.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = testEnv(platform.env)
const BOB = '2'
const CAROL = '3'
const DAVE = '4'
let alice = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await resetCommunities(db)
  alice = await signIn(env)
  await orm.insert(accounts).values([
    { user_id: BOB, handle: 'bob', created_at: 10 },
    { user_id: CAROL, handle: 'carol', created_at: 20 },
    { user_id: DAVE, handle: 'dave', created_at: 30 },
  ])
})
afterAll(() => platform.dispose())

/** The names under a heading of the page, with whether each is followed. */
async function named(heading: string, cookie: string) {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/', { headers: { Cookie: cookie } }),
    env,
  )
  const page = parseDocument(await response.text())
  const section = DomUtils.getElementsByTagName('section', page).find(
    (part) =>
      DomUtils.getElementsByTagName('h2', part)
        .map((title) => DomUtils.textContent(title).trim())
        .join() === heading,
  )
  return DomUtils.getElementsByTagName('li', section ?? []).map((item) => {
    const [link] = DomUtils.getElementsByTagName('a', item)
    const [mark] = DomUtils.getElementsByTagName('button', item)
    const name = link?.attribs.href?.slice('/@'.length)
    return mark?.attribs['aria-pressed'] === 'true' ? `${name} followed` : name
  })
}
const people = (cookie = alice) => named('あたらしい顔ぶれ', cookie)
const communities = (cookie = alice) => named('コミュニティ', cookie)

/** People who registered after the others, the last one first. */
const seedLater = (count: number) =>
  orm.insert(accounts).values(
    Array.from({ length: count }, (_, i) => ({
      user_id: `9${i}`,
      handle: `p${i}`,
      created_at: 100 + i,
    })),
  )

test('F44-AC17: Given people who published nothing, When Alice opens the page, Then the newest come first, and not herself', async () => {
  expect(await people()).toEqual(['dave', 'carol', 'bob'])
})

test('F44-AC17: Given people Alice muted, blocked, who blocked her, or who are suspended, followed or not, When she opens the page, Then none of them is named', async () => {
  const EVE = '5'
  const FRANK = '6'
  await orm.insert(accounts).values([
    { user_id: EVE, handle: 'eve', created_at: 40 },
    { user_id: FRANK, handle: 'frank', created_at: 50 },
  ])
  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: CAROL, created_at: 1 })
  await orm.insert(blocks).values([
    { blocker_user_id: DAVE, blocked_user_id: OWNER_ID, created_at: 1 },
    { blocker_user_id: OWNER_ID, blocked_user_id: EVE, created_at: 1 },
  ])
  await orm.insert(suspensions).values({
    user_id: FRANK,
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  expect(await people()).toEqual(['bob'])
  // Follows made before the mute, the blocks or the suspension stay stored;
  // they do not bring anyone back.
  await orm.insert(follows).values(
    [CAROL, DAVE, EVE, FRANK].map((followee) => ({
      follower_user_id: OWNER_ID,
      followee_user_id: followee,
      created_at: 0,
    })),
  )
  expect(await people()).toEqual(['bob'])
})

test('F44-AC17: Given Alice follows Dave and then everyone, When she opens the page, Then those she does not follow come first, and all are named at last', async () => {
  await follow(db, { follower: OWNER_ID, followee: DAVE, now: 1 })
  expect(await people()).toEqual(['carol', 'bob', 'dave followed'])
  for (const followee of [BOB, CAROL])
    await follow(db, { follower: OWNER_ID, followee, now: 2 })
  expect(await people()).toEqual([
    'dave followed',
    'carol followed',
    'bob followed',
  ])
})

test('F44-AC17: Given more people than are shown, When Alice, who follows one of them, opens the page, Then twelve are named, and not the one she follows', async () => {
  await follow(db, { follower: OWNER_ID, followee: DAVE, now: 1 })
  await seedLater(10)
  expect(await people()).toEqual([
    ...Array.from({ length: 10 }, (_, n) => `p${9 - n}`),
    'carol',
    'bob',
  ])
})

test('F44-AC17: Given a visitor who is not signed in, When they open the page, Then everybody but the suspended is named, the newest first', async () => {
  await orm.insert(suspensions).values({
    user_id: CAROL,
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  expect(await people('')).toEqual(['dave', 'bob', 'owner'])
})

test('F44-AC18: Given thirteen communities made at different times and Alice follows one, When the page is opened, Then twelve come, the newest first, without the one she follows', async () => {
  for (let n = 1; n <= 13; n += 1)
    await seedCommunity(db, {
      id: n,
      handle: `c${n}`,
      links: [`https://c${n}.example/`],
      creator: BOB,
      now: n,
    })
  await followCommunity(db, { userId: OWNER_ID, communityId: 12, now: 40 })
  const all = Array.from({ length: 13 }, (_, n) => `c${13 - n}`)
  expect(await communities()).toEqual(all.filter((name) => name !== 'c12'))
  // A visitor who is not signed in follows none.
  expect(await communities('')).toEqual(all.slice(0, 12))
})
