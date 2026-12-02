import { externalDocumentPath } from './external-document'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { externalTalks, mutes } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { addExternalTalk } from './external-talk-store'
import { seedCommunity, seedTalkLink } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
afterAll(() => platform.dispose())

test('F46-AC45: a direct visit collects distinct slides from all visible placements', async () => {
  const primary = 'https://talks.openwebconf.org/current'
  const common = 'https://talks.openwebconf.org/shared'
  const other = 'https://talks.openwebconf.org/other'
  const hidden = 'https://talks.openwebconf.org/hidden-meeting'
  for (const [meeting, source, title] of [
    ['first', primary, 'Current document'],
    ['second', primary, 'Current at second meeting'],
    ['removed', primary, 'Removed placement'],
    ['first', common, 'First shared listing'],
    ['second', common, 'Second shared listing'],
    ['second', other, 'Only at second meeting'],
    ['removed', hidden, 'Only at hidden placement'],
  ] as const) {
    const result = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 20,
      meetingUrl: 'https://events.openwebconf.org/' + meeting,
      url: source,
      title,
      presenter: '',
      playerUrl: null,
    })
    expect(result.kind).toBe('added')
  }
  await drizzle(env.DB)
    .update(externalTalks)
    .set({ hidden_at: 21 })
    .where(eq(externalTalks.title, 'Removed placement'))
  await seedPublic(env.DB, 'related-native', 22, 'Native material')
  for (const meeting of ['first', 'second']) {
    await seedTalkLink(env.DB, {
      deckId: 'related-native',
      url: 'https://events.openwebconf.org/' + meeting,
      kind: 'other',
    })
  }
  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/view/talks.openwebconf.org/current'),
    env,
  )
  expect(response.status).toBe(200)
  const body = await response.text()
  const href = (slug: string) =>
    'href="/view/talks.openwebconf.org/' + slug + '"'
  expect(body.split('href="/@owner/related-native"')).toHaveLength(2)
  expect(body.split(href('shared'))).toHaveLength(2)
  expect(body).toContain(href('other'))
  expect(body).not.toContain(href('hidden-meeting'))
  expect(body).not.toContain(href('current'))
  const reader = await signIn(env, 'reader', { id: '2' })
  await drizzle(env.DB).insert(mutes).values({
    muter_user_id: '2',
    muted_user_id: OWNER_ID,
    created_at: 24,
  })
  const muted = await server.fetch(
    new Request(TEST_ORIGIN + '/view/talks.openwebconf.org/current', {
      headers: { Cookie: reader },
    }),
    env,
  )
  const mutedBody = await muted.text()
  expect(mutedBody).not.toContain('href="/@owner/related-native"')
  expect(mutedBody).toContain(href('other'))
})

test('F46-AC45: a source in 110 meetings includes material from its last meeting', async () => {
  const source = 'https://talks.openwebconf.org/tour'
  await env.DB.prepare(`WITH RECURSIVE meetings(n) AS (
    SELECT 1 UNION ALL SELECT n + 1 FROM meetings WHERE n < 110
  ) INSERT INTO external_talks
    (community_id, gather_key, meeting_url, url, normalized_url, title, presenter, added_by, created_at)
    SELECT 1, 'https://events.openwebconf.org/tour/' || n, 'https://events.openwebconf.org/tour/' || n,
      ?, ?, 'Tour', '', ?, n FROM meetings`)
    .bind(source, source, OWNER_ID)
    .run()
  const result = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 111,
    meetingUrl: 'https://events.openwebconf.org/tour/110',
    url: 'https://talks.openwebconf.org/finale',
    title: 'Finale',
    presenter: '',
    playerUrl: null,
  })
  expect(result.kind).toBe('added')
  const response = await server.fetch(
    new Request(TEST_ORIGIN + externalDocumentPath(source)),
    env,
  )
  expect(response.status).toBe(200)
  expect(await response.text()).toContain(
    'href="/view/talks.openwebconf.org/finale"',
  )
})
