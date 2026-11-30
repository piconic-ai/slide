import { count, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { communities, externalTalks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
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
})
afterAll(() => platform.dispose())

const input = {
  communityId: 1,
  meetingUrl: 'https://group.connpass.com/event/123/',
  gatherKey: 'https://connpass.com/event/123',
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
    .where(eq(externalTalks.gather_key, input.gatherKey))
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({
    normalized_url: input.url,
    meeting_url: input.meetingUrl,
    title: 'One',
    presenter: 'A',
    player_url: null,
    added_by: 'organizer',
    created_at: 100,
  })
  expect(
    await addExternalTalk(database, {
      ...input,
      gatherKey: 'https://connpass.com/event/456',
      meetingUrl: 'https://group.connpass.com/event/456/',
    }),
  ).toMatchObject({ kind: 'added' })
})

test('F46-AC8: Given a gathering with 99 external slides, When two organizers add distinct slides at once, Then the 100th is saved and the other is refused as full', async () => {
  const meetingUrl = 'https://events.example/november'
  const row = { ...input, meetingUrl, gatherKey: meetingUrl }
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
