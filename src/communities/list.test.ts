import { DomUtils, parseDocument } from 'htmlparser2'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { landingOf } from '../auth/landing'
import { block } from '../blocks/store'
import { communities, handles, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { followCommunity } from './follow-store'
import { listNewCommunities } from './list-store'
import { resetCommunities, seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = testEnv(platform.env) as unknown as Env
const BOB = '2'
let bob = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await drizzle(db).delete(suspensions)
  await signIn(env)
  bob = await signIn(env, 'bob', { id: BOB })
})
afterAll(() => platform.dispose())

/**
 * Makes `count` communities straight in D1, community `n` made at second
 * `n`: no links, so none has talks.
 */
async function seedMany(count: number, from = 1) {
  const orm = drizzle(db)
  for (let n = from; n < from + count; n += 1) {
    await orm.insert(communities).values({
      id: n,
      name: `Community ${n}`,
      color: 'navy',
      created_at: n,
    })
    await orm.insert(handles).values({
      handle: `c${n}`,
      owner_kind: 'community',
      owner_id: String(n),
      created_at: n,
    })
  }
}

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )
/** The "+" of each community, by how it is called, and whether it is pressed. */
const offers = (html: string) => {
  const list = DomUtils.findOne(
    ({ attribs }) => attribs.class === 'community-names',
    parseDocument(html).children,
  )
  return DomUtils.findAll(
    ({ attribs }) => attribs.class === 'plus',
    list?.children ?? [],
  ).map(({ attribs }) => ({
    name: attribs['aria-label'],
    followed: attribs['aria-pressed'] === 'true',
  }))
}
const hrefs = async (response: Response) =>
  [
    ...withoutBfMarks(await response.text()).matchAll(
      /<li>\s*<span class="community-logo[^>]*>[^<]*<\/span>\s*<a[^>]*? href="\/@([a-z0-9-]+)"/g,
    ),
  ].map((match) => match[1])

test('F30-AC47: Given communities made at different times, When /communities is opened signed out, Then every one is listed, the newest made first, though none has a talk', async () => {
  await seedMany(3)
  const response = await open('/communities')
  expect(response.status).toBe(200)
  expect(await hrefs(response)).toEqual(['c3', 'c2', 'c1'])
})

test('F30-AC47: Given communities made in the same second, When the list is read, Then they keep one order', async () => {
  const orm = drizzle(db)
  await seedMany(3)
  await orm.update(communities).set({ created_at: 5 })
  const first = await listNewCommunities(db, { limit: 50, offset: 0 })
  const again = await listNewCommunities(db, { limit: 50, offset: 0 })
  expect(first.map((row) => row.id)).toEqual([3, 2, 1])
  expect(again).toEqual(first)
})

test('F30-AC47: Given 51 communities, When the pages are opened, Then the first has 50 and "next", the second has the oldest and "previous"', async () => {
  await seedMany(51)
  const first = await open('/communities')
  const firstHtml = await first.clone().text()
  expect(await hrefs(first)).toHaveLength(50)
  expect(firstHtml).toContain('rel="next" href="/communities?page=2"')
  expect(firstHtml).not.toContain('rel="prev"')
  const second = await open('/communities?page=2')
  const secondHtml = await second.clone().text()
  expect(await hrefs(second)).toEqual(['c1'])
  expect(secondHtml).toContain('rel="prev" href="/communities"')
  expect(secondHtml).not.toContain('rel="next"')
})

test('F30-AC47: Given a page past the end, When it is opened, Then it says no community is there and leads back', async () => {
  await seedMany(2)
  const response = await open('/communities?page=3')
  expect(response.status).toBe(200)
  const body = await response.text()
  expect(body).toContain('このページには、コミュニティがありません。')
  expect(body).toContain('rel="prev" href="/communities"')
})

test.each(['0', '-1', 'two', '1.5', ''])(
  'F30-AC47: Given ?page=%s, When /communities is opened, Then it is not found',
  async (page) => {
    const response = await open(`/communities?page=${page}`)
    expect(response.status).toBe(404)
  },
)

test('F30-AC47: Given no community, When /communities is opened, Then it says there is none yet, in each language', async () => {
  expect(await (await open('/communities')).text()).toContain(
    'コミュニティは、まだありません。',
  )
  expect(await (await open('/communities?lang=en')).text()).toContain(
    'No communities yet.',
  )
})

test('F30-AC47: Given a community made by someone the reader blocked, When the reader opens /communities, Then it is listed: a community is not a person', async () => {
  await seedCommunity(db, {
    id: 61,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
  await block(db, { blocker: BOB, blocked: OWNER_ID, now: 40 })
  expect(await hrefs(await open('/communities', bob))).toEqual(['kanagawapm'])
})

test('F30-AC47: Given a community being deleted, which holds no handle, When /communities is opened, Then it is neither listed nor counted', async () => {
  await seedMany(2)
  await drizzle(db).delete(handles).where(eq(handles.handle, 'c2'))
  const response = await open('/communities')
  expect(await hrefs(response)).toEqual(['c1'])
  const [row] = await drizzle(db).all<{ count: number }>(
    sql`SELECT count(*) AS count FROM ${communities}`,
  )
  expect(row?.count).toBe(2)
})

test('F30-AC99: Given communities, one of which the reader follows, When they open the list, Then each has its name alone and the way to follow it, and the followed one is marked', async () => {
  await seedMany(2)
  await drizzle(db)
    .update(communities)
    .set({ name: '<b>Tea</b>', description: 'Meetups in Yokohama' })
    .where(eq(communities.id, 1))
  await followCommunity(db, { userId: BOB, communityId: 1, now: 9 })
  const body = await (await open('/communities', bob)).text()
  expect(body).toContain('&lt;b&gt;Tea&lt;/b&gt;')
  expect(body).not.toContain('<b>Tea</b>')
  expect(body).not.toContain('Meetups in Yokohama')
  expect(offers(body)).toEqual([
    { name: 'Community 2 をフォローする', followed: false },
    { name: '<b>Tea</b> をフォローする', followed: true },
  ])
  // Whoever is not signed in is asked to, and comes back to this list.
  const visitor = await (await open('/communities')).text()
  expect(offers(visitor).map(({ followed }) => followed)).toEqual([
    false,
    false,
  ])
  expect(visitor).toContain('/login?to=%2Fcommunities')
})

test('F30-AC99: Given a reader who is suspended, When they open the list, Then each has its name, and nothing they could not use', async () => {
  await seedMany(2)
  await drizzle(db)
    .insert(suspensions)
    .values({ user_id: BOB, reason: 'x', suspended_at: 1, suspended_by: 'op' })
  const response = await open('/communities', bob)
  const body = await response.clone().text()
  expect(offers(body)).toEqual([])
  expect(await hrefs(response)).toEqual(['c2', 'c1'])
})

test('F30-AC99: Given the way to sign in from the list, When the sign-in ends, Then it lands on the list', () => {
  expect(landingOf('/communities')).toBe('/communities')
  expect(landingOf('/communities?page=2')).not.toBe('/communities?page=2')
})
