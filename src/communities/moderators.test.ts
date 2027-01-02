import { DomUtils, parseDocument } from 'htmlparser2'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { accounts, communityModerators, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { resetCommunities, seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = drizzle(platform.env.DB)
const env = testEnv(platform.env)
const path = '/communities/61/moderators'
let admin = ''
let guest = ''
beforeAll(() => applyMigrations(platform.env.DB))
beforeEach(async () => {
  await resetCommunities(platform.env.DB)
  admin = await signIn(env)
  guest = await signIn(env, 'haru', { id: '20', name: '春' })
  await seedCommunity(env.DB, {
    id: 61,
    handle: 'yapc',
    links: ['https://yapc.connpass.com/'],
  })
  await seedCommunity(env.DB, {
    id: 62,
    handle: 'other',
    creator: '20',
    links: ['https://other.connpass.com/'],
  })
})
afterAll(() => platform.dispose())

function request(url: string, cookie: string, fields?: Record<string, string>) {
  return server.fetch(
    new Request(TEST_ORIGIN + url, {
      method: fields ? 'POST' : 'GET',
      headers: { Cookie: cookie, ...(fields ? { Origin: TEST_ORIGIN } : {}) },
      body: fields ? new URLSearchParams(fields) : undefined,
    }),
    env,
  )
}
const appoint = (cookie = admin, fields = { userId: '20', handle: 'haru' }) =>
  request(path, cookie, fields)
const grants = () => db.select().from(communityModerators)
const search = (query: string) =>
  request(path + '/accounts?q=' + encodeURIComponent(query), admin)

test('Given short handles and longer matches, when an admin searches, then short queries match exactly and prefixes return bounded public cards', async () => {
  await db.insert(accounts).values([
    ...['h', 'ha', 'haruka', 'haruto'].map((handle) => ({
      handle,
      user_id: handle,
      created_at: 1,
    })),
    ...Array.from({ length: 12 }, (_, i) => ({
      handle: 'long' + String(i).padStart(2, '0'),
      user_id: 'l' + i,
      created_at: 1,
    })),
    ...Array.from({ length: 10 }, (_, i) => ({
      handle: 'har0' + i,
      user_id: 'legacy' + i + '@example.org',
      created_at: 1,
    })),
  ])
  await db.insert(suspensions).values({
    user_id: 'haruto',
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  for (const q of ['h', 'ha'])
    expect(await (await search(q)).json()).toEqual([
      { userId: q, name: null, handle: q, avatarUrl: '/avatars/' + q + '?v=g' },
    ])
  const response = await search(' @HAR ')
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  expect(await response.json()).toEqual([
    { userId: '20', name: '春', handle: 'haru', avatarUrl: '/avatars/20?v=g' },
    {
      userId: 'haruka',
      name: null,
      handle: 'haruka',
      avatarUrl: '/avatars/haruka?v=g',
    },
  ])
  expect(await (await search('long')).json()).toHaveLength(10)
  for (const q of ['', '@', 'ha*', 'other'])
    expect(await (await search(q)).json()).toEqual([])
})

test('Given a selected account, when an admin appoints it and later revokes it, then the roster tracks the grant and retries preserve it', async () => {
  const first = await appoint()
  expect(first.status).toBe(303)
  expect(first.headers.get('Location')).toBe(
    '/@yapc/edit?notice=moderator-added#moderators',
  )
  expect((await appoint()).headers.get('Location')).toContain(
    'moderator-already',
  )
  expect(await grants()).toEqual([
    expect.objectContaining({ community_id: 61, user_id: '20' }),
  ])
  const page = await (await request('/@yapc/edit', admin)).text()
  expect(page).toMatch(/bf-s="ModeratorPanel_/u)
  expect(page).toMatch(
    /src="\/components\/assets\/components\/AccountPicker\.tsx-[^"]+\.js"/u,
  )
  expect(page).toContain('id="moderator-account"')
  // F30-AC105: the line names them, and is open to tell what was just done in it.
  const line = async (query: string) => {
    const html = await (await request('/@yapc/edit' + query, admin)).text()
    const item = DomUtils.getElementById(
      'moderators',
      parseDocument(html).children,
    )!
    const [summary] = DomUtils.getElementsByTagName('summary', item)
    return {
      open: 'open' in item.attribs,
      says: DomUtils.textContent(summary!),
      told: DomUtils.textContent(item).includes('モデレーターに任命しました。'),
    }
  }
  expect(await line('')).toEqual({
    open: false,
    says: 'モデレーター春',
    told: false,
  })
  expect(await line('?notice=moderator-added')).toEqual({
    open: true,
    says: 'モデレーター春',
    told: true,
  })
  expect(page).toContain(path + '/20/remove')
  await db
    .insert(communityModerators)
    .values({ community_id: 62, user_id: '20', added_at: 1 })
  const remove = await request(path + '/20/remove', admin, {})
  expect(remove.headers.get('Location')).toContain('moderator-removed')
  expect(
    (await request(path + '/20/remove', admin, {})).headers.get('Location'),
  ).toContain('moderator-absent')
  expect(await grants()).toEqual([
    { community_id: 62, user_id: '20', added_at: 1 },
  ])
})

test('Given a moderator who administers another community, when they use its neighbour’s management routes, then neither their session nor a signed-out request can change or search it', async () => {
  await appoint()
  for (const cookie of ['', guest]) {
    expect((await request('/@yapc/edit', cookie)).status).toBe(404)
    expect((await request(path + '/accounts?q=har', cookie)).status).toBe(404)
    expect((await appoint(cookie)).status).toBe(404)
    expect((await request(path + '/20/remove', cookie, {})).status).toBe(404)
  }
  expect(await grants()).toHaveLength(1)
})

test('Given a stale card or invalid target, when an admin appoints it, then no account receives the grant', async () => {
  await db
    .insert(accounts)
    .values({ user_id: '21', handle: 'haruka', created_at: 1 })
  for (const fields of [
    { userId: '20', handle: 'haruka' },
    { userId: '21', handle: 'haru' },
    { userId: '', handle: 'haru' },
    { userId: '20', handle: '?' },
    { userId: '21', handle: 'yapc' },
  ]) {
    expect((await appoint(admin, fields)).headers.get('Location')).toContain(
      'moderator-unknown',
    )
  }
  await db.insert(suspensions).values({
    user_id: '20',
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  expect((await appoint()).headers.get('Location')).toContain(
    'moderator-unknown',
  )
  expect(await grants()).toEqual([])
})

test('F30-AC78, F30-AC79: Given an admin using the enhanced form, when they appoint and remove a selected account, then both writes return a notice and the roster reflects each change', async () => {
  for (const [action, notice, count] of [
    [path, 'moderator-added', 1],
    [path + '/20/remove', 'moderator-removed', 0],
  ] as const) {
    const response = await server.fetch(
      new Request(TEST_ORIGIN + action, {
        method: 'POST',
        headers: {
          Cookie: admin,
          Origin: TEST_ORIGIN,
          Accept: 'application/json',
        },
        body: new URLSearchParams({ userId: '20', handle: 'haru' }),
      }),
      env,
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ notice })
    const roster = await request(path, admin)
    expect(await roster.json()).toHaveLength(count)
  }
})
