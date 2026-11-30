import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import type { Client } from '@modelcontextprotocol/client'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { communityLinks, externalTalks, mcpGrants } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  testEnv,
  withInvited,
} from '../publication/test-support'
import { saveExternalReport } from '../reports/external-store'
import { callTool, connectAgent, mcpClient } from './test-connect'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const env = withInvited(testEnv(platform.env))
let client: Client
const meeting = {
  communityId: 1,
  meetingUrl: 'https://study.connpass.com/event/123/',
}
const slide = {
  ...meeting,
  url: 'https://speakerdeck.com/speaker/intro',
  title: 'Intro',
  presenter: 'A',
  playerUrl: 'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef',
}

beforeAll(async () => {
  await applyMigrations(database)
  const owner = await signIn(env, 'alice')
  for (const [id, handle] of [
    [1, 'study'],
    [2, 'second'],
  ] as const) {
    await seedCommunity(database, {
      id,
      handle,
      links: ['https://' + handle + '.connpass.com/'],
    })
  }
  await signIn(env, 'bob', { id: 'bob' })
  await seedCommunity(database, {
    id: 99,
    handle: 'foreign',
    creator: 'bob',
    links: ['https://foreign.connpass.com/'],
  })
  client = await mcpClient(
    env,
    (await connectAgent(env, owner)).tokens.access_token,
  )
})
afterAll(async () => {
  await client.close()
  await platform.dispose()
})

const db = drizzle(database)
const add = async (fields: Record<string, unknown> = {}) =>
  (await callTool(client, 'add_external_talk', { ...slide, ...fields })).data
const list = async (fields: Record<string, unknown> = {}) =>
  (await callTool(client, 'list_external_talks', { ...meeting, ...fields }))
    .data.talks
const remove = async (communityId: number, talkId: unknown) =>
  (await callTool(client, 'remove_external_talk', { communityId, talkId })).data

test('F46-AC23 F46-AC15: Given a community admin, When the agent adds, lists and removes an external slide, Then only the originating community can manage it', async () => {
  const { id } = await add()
  expect(id).toEqual(expect.any(Number))
  expect(await list()).toEqual([
    {
      id,
      url: slide.url,
      title: 'Intro',
      presenter: 'A',
      playerUrl: slide.playerUrl,
    },
  ])
  expect(await list({ communityId: 2 })).toEqual([])
  expect((await remove(2, id)).error).toBe('unknown_external_talk')
  expect((await add({ url: slide.url + '#page' })).error).toBe('duplicate')
  expect(await remove(1, id)).toEqual({ removed: true })
  expect(await list()).toEqual([])
})

test('F46-AC23: Given a reported external slide, When its administrator removes it, Then the agent confirms removal', async () => {
  const { id } = await add({ url: 'https://slides.example/reported' })
  const target = { id: Number(id), pageUrl: meeting.meetingUrl }
  expect(
    await saveExternalReport(
      database,
      target,
      'bob',
      { reason: 'other', note: '' },
      100,
    ),
  ).toBe(true)
  expect(await remove(1, id)).toEqual({ removed: true })
  expect(await list()).toEqual([])
})

test('F46-AC15: Given an unsupported player URL, When the agent adds an external slide, Then it gets the reason and no row is saved', async () => {
  expect(
    (await add({ playerUrl: 'https://other.example/player/123' })).error,
  ).toBe('unsupported_player_url')
  expect(await list()).toEqual([])
})

test('F46-AC23: Given a hidden external slide, When its administrator lists or removes it, Then it stays hidden and stored', async () => {
  const { id } = await add({ url: 'https://slides.example/hidden' })
  await db
    .update(externalTalks)
    .set({ hidden_at: 100 })
    .where(eq(externalTalks.id, Number(id)))
  expect(await list()).toEqual([])
  expect((await remove(1, id)).error).toBe('unknown_external_talk')
  expect(
    await db
      .select({ hidden: externalTalks.hidden_at })
      .from(externalTalks)
      .where(eq(externalTalks.id, Number(id)))
      .get(),
  ).toEqual({ hidden: 100 })
})

test.each(['gathering', 'community'])(
  'F46-AC23: Given a slide still visible only on the %s page, When its administrator lists and removes it, Then the row is returned and removed',
  async (surface) => {
    const communityId = surface === 'gathering' ? 10 : 11
    const bare = 'https://' + surface + '.example/'
    const www = 'https://www.' + surface + '.example/'
    await seedCommunity(database, {
      id: communityId,
      handle: surface,
      links: [bare, www],
    })
    const original = surface === 'gathering' ? www : bare
    const args = { communityId, meetingUrl: bare }
    const { id } = await add({ communityId, meetingUrl: original })
    if (surface === 'community') {
      await seedPublic(database, 'article', 100, 'Community article')
      await seedTalkLink(database, {
        deckId: 'article',
        url: www,
        kind: 'article',
      })
    }
    await seedPublic(database, surface, 100, 'Gathering')
    await seedTalkLink(database, { deckId: surface, url: bare })
    await db.delete(communityLinks).where(eq(communityLinks.url, original))
    expect(await list(args)).toEqual([expect.objectContaining({ id })])
    expect((await remove(communityId, id)).removed).toBe(true)
  },
)

const calls = [
  ['add_external_talk', slide],
  ['list_external_talks', meeting],
  ['remove_external_talk', { talkId: 1, communityId: 1 }],
] as const
test('F46-AC23: Given a connection for a non-admin, When it tries all three tools, Then each gives an authorization reason', async () => {
  for (const [name, args] of calls)
    expect(
      (await callTool(client, name, { ...args, communityId: 99 })).data.error,
    ).toBe('not_community_admin')
})
test('F46-AC23 F46-AC24: Given a connection that granted only upload and export, When it calls the external tools, Then all require new consent and existing tools still work', async () => {
  await db.update(mcpGrants).set({ scope: 'slides:upload slides:export' })
  for (const [name, args] of calls)
    expect((await callTool(client, name, args)).data.error).toBe(
      'reconnect_required',
    )
  expect((await callTool(client, 'list_slides')).isError).toBe(false)
})
