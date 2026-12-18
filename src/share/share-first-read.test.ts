import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import {
  resetCommunities,
  seedCommunity,
} from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import { renameHandle } from '../handles/store'
import {
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import type { Handle } from './handle'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const get = (path: string, headers: Record<string, string> = {}) =>
  server.fetch(new Request(TEST_ORIGIN + path, { headers }), env)

let owner = ''
beforeAll(() => applyMigrations(db))
afterAll(() => platform.dispose())
beforeEach(async () => {
  await resetCommunities(db)
  owner = await signIn(env, 'alice')
  await seedPublic(db, 'talk', 100, 'Public talk')
})

test('Given a moved handle, When a reader opens a numbered page, Then the redirect preserves the page and language', async () => {
  await renameHandle(db, {
    owner: { kind: 'person', id: OWNER_ID },
    to: 'alice-new' as Handle,
    now: Math.floor(Date.now() / 1000),
  })
  const response = await get('/@alice/talk/2?lang=en')
  expect(response.status).toBe(301)
  expect(response.headers.get('Location')).toBe('/@alice-new/talk/2?lang=en')
})

test('Given a community handle, When a reader opens its slides tab, Then the community answers', async () => {
  await seedCommunity(db, {
    id: 3,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
  const response = await get('/@kanagawapm/slides')
  expect(response.status).toBe(200)
  expect(await response.text()).toContain('Kanagawa.pm')
  expect((await get('/@kanagawapm/talk')).status).toBe(404)
})

test.each(['/@nobody/talk', '/@alice/draft'])(
  'Given no public deployment at %s, When a reader opens it, Then it is unavailable',
  async (path) => {
    await seedDeck(db, 'draft')
    expect((await get(path)).status).toBe(404)
  },
)

test('Given a suspended author, When a reader opens their published slide, Then it is unavailable', async () => {
  await db
    .prepare(
      "INSERT INTO suspensions (user_id,reason,suspended_at,suspended_by) VALUES (?,'review',101,'op')",
    )
    .bind(OWNER_ID)
    .run()
  expect((await get('/@alice/talk')).status).toBe(404)
})

test('Given another ready version, When the author requests it, Then only the author sees its preview', async () => {
  const version = await seedDeployment(db, 'talk')
  const path = '/@alice/talk?v=' + version
  const reader = await get(path, { Cookie: 'lang=en' })
  expect(reader.status).toBe(200)
  expect(await reader.text()).toContain('Public talk')
  const preview = await get(path, { Cookie: owner })
  expect(preview.status).toBe(200)
  expect(preview.headers.get('Cache-Control')).toContain('no-store')
  expect(await preview.text()).toContain(
    'https://d-' + version + '.content.example',
  )
})

test('Given a published slide, When an iframe follows its link, Then the parent receives the navigation', async () => {
  const response = await get('/@alice/talk', { 'Sec-Fetch-Dest': 'iframe' })
  expect(response.status).toBe(200)
  expect(await response.text()).toContain('slide:open')
})
