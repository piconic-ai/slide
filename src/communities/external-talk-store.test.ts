import { count, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import {
  communities,
  communityAdmins,
  communityLinks,
  communityFeedEvents,
  lumaEventAliases,
  externalTalks,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedPublic, signIn, testEnv } from '../publication/test-support'
import { seedTalkLink } from './test-communities'
import { addExternalTalk } from './external-talk-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
beforeAll(async () => {
  await applyMigrations(database)
  await db.insert(communities).values([
    { id: 1, name: 'First', color: 'red', created_at: 1 },
    { id: 2, name: 'Second', color: 'navy', created_at: 1 },
  ])
  await db.insert(communityAdmins).values(
    [1, 2].map((community_id) => ({
      community_id,
      user_id: 'organizer',
      added_at: 100,
    })),
  )
  await db.insert(communityLinks).values(
    [
      'group.connpass.com',
      'other.connpass.com',
      'events.example',
      'www.events.example',
    ].map((host, i) => ({
      community_id: (i % 2) + 1,
      url: `https://${host}/`,
      kind: 'web' as const,
      host,
      created_at: 100,
    })),
  )
})
afterAll(() => platform.dispose())

const input = {
  communityId: 1,
  meetingUrl: 'https://group.connpass.com/event/123/',
  url: 'https://slides.example/one',
  title: 'One',
  presenter: 'A',
  playerUrl: null,
  addedBy: 'organizer',
  now: 100,
}

test('F46-AC7: Given two spellings of one slide URL, When submitted concurrently to the same gathering, Then one is saved and the other is refused as a duplicate', async () => {
  const results = await Promise.all([
    addExternalTalk(database, input),
    addExternalTalk(database, {
      ...input,
      communityId: 2,
      meetingUrl: 'https://other.connpass.com/event/123/',
      url: 'http://www.slides.example/one/?utm_source=a#p2',
    }),
  ])
  expect(results.map((result) => result.kind).sort()).toEqual([
    'added',
    'duplicate',
  ])
  const rows = await db
    .select()
    .from(externalTalks)
    .where(eq(externalTalks.gather_key, 'https://connpass.com/event/123'))
  expect(rows).toHaveLength(1)
  expect(rows[0].meeting_url).toBe(
    results[0].kind === 'added'
      ? input.meetingUrl
      : 'https://other.connpass.com/event/123/',
  )
  expect(rows[0]).toMatchObject({
    normalized_url: input.url,
    title: 'One',
    presenter: 'A',
    player_url: null,
    added_by: 'organizer',
    created_at: 100,
  })
  expect(
    await addExternalTalk(database, {
      ...input,
      meetingUrl: 'https://group.connpass.com/event/456/',
    }),
  ).toMatchObject({ kind: 'added' })
})

test('F46-AC8: Given a gathering with 99 external slides, When two organizers add distinct slides at once, Then the 100th is saved and the other is refused as full', async () => {
  const meetingUrl = 'https://events.example/november'
  const row = { ...input, meetingUrl }
  for (let n = 1; n <= 99; n++) {
    const result = await addExternalTalk(database, {
      ...row,
      url: `https://slides.example/${n}`,
    })
    expect(result.kind).toBe('added')
  }
  const results = await Promise.all([
    addExternalTalk(database, { ...row, url: 'https://slides.example/100' }),
    addExternalTalk(database, {
      ...row,
      communityId: 2,
      meetingUrl: 'https://www.events.example/november',
      url: 'https://slides.example/101',
    }),
  ])
  expect(results.map((result) => result.kind).sort()).toEqual(['added', 'full'])
  expect(
    await db
      .select({ total: count() })
      .from(externalTalks)
      .where(eq(externalTalks.gather_key, meetingUrl))
      .get(),
  ).toEqual({ total: 100 })
  expect(
    await addExternalTalk(database, {
      ...row,
      url: 'https://slides.example/1',
    }),
  ).toEqual({ kind: 'duplicate' })
})

test('F46-AC2: Given a person who is not an admin, When adding to a matching gathering, Then the write is refused', async () => {
  const url = 'https://slides.example/unauthorized'
  expect(
    await addExternalTalk(database, { ...input, url, addedBy: 'other' }),
  ).toEqual({ kind: 'forbidden' })
  expect(
    await db.select().from(externalTalks).where(eq(externalTalks.url, url)),
  ).toHaveLength(0)
})

test('F46-AC3: Given a calendar that lists a gathering with no hosted slides, When an admin adds a talk using its Luma alias, Then it is saved under the named gathering', async () => {
  const [link] = await db
    .insert(communityLinks)
    .values({
      community_id: 1,
      kind: 'luma',
      url: 'https://api.luma.com/ics/get?entity=calendar&id=cal-demo',
      host: null,
      created_at: 100,
    })
    .returning()
  const meetingUrl = 'https://lu.ma/event/evt-123'
  const key = 'https://luma.com/team-meeting'
  await db.insert(lumaEventAliases).values({
    alias_key: 'https://luma.com/event/evt-123',
    event_key: key,
    added_at: 100,
  })
  await db
    .insert(communityFeedEvents)
    .values({ link_id: link.id, event_key: key, added_at: 100 })
  const added = await addExternalTalk(database, { ...input, meetingUrl })
  expect(added.kind).toBe('added')
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.gather_key, key))
      .get(),
  ).toMatchObject({ meeting_url: meetingUrl, community_id: 1 })
})

test('F46-AC4: Given an admin and an unrelated gathering, When adding a slide, Then there is a mismatch reason and nothing is stored', async () => {
  const meetingUrl = 'https://other.connpass.com/event/654/'
  expect(await addExternalTalk(database, { ...input, meetingUrl })).toEqual({
    kind: 'meetingUrl',
  })
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl)),
  ).toHaveLength(0)
})

test('F46-AC1: Given a public event already in the community, When its admin adds a slide from its canonical gathering URL, Then that event receives the slide', async () => {
  await signIn(testEnv(platform.env))
  await seedPublic(database, 'hosted', 100, 'Hosted')
  await seedTalkLink(database, {
    deckId: 'hosted',
    url: 'https://group.connpass.com/event/789/',
  })
  const meetingUrl = 'https://connpass.com/event/789/'
  expect((await addExternalTalk(database, { ...input, meetingUrl })).kind).toBe(
    'added',
  )
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl))
      .get(),
  ).toMatchObject({
    gather_key: 'https://connpass.com/event/789',
    community_id: 1,
  })
})
