import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  signIn,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'
import { seedCommunity } from './test-communities'
import { addExternalTalk, listManagedMeetingTalks } from './external-talk-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const database = env.DB
const meeting = 'https://meet.example/show'
const event = 'https://group.connpass.com/event/321/'
const key = 'https://slides.example/keynote'
const canonical = '/@alice/slides.example/keynote'
beforeAll(async () => {
  await applyMigrations(database)
  await signIn(env, 'alice')
  await seedCommunity(database, {
    id: 1,
    handle: 'organizers',
    links: ['https://meet.example/', 'https://group.connpass.com/'],
  })
  for (const meetingUrl of [meeting, event]) {
    expect(
      await addExternalTalk(database, {
        communityId: 1,
        meetingUrl,
        url: 'http://WWW.SLIDES.example/keynote/?utm_source=meet',
        title: 'Curated title',
        presenter: 'Curated speaker',
        playerUrl: null,
        addedBy: '722500',
        now: 10,
      }),
    ).toMatchObject({ kind: 'added' })
  }
})
afterAll(() => platform.dispose())

test('F47-AC20, F47-AC21, F47-AC22: Given a gathering, event and community tab listing one external document, When the author registers, publishes, pauses and deletes it, Then all three follow the same claim', async () => {
  const pages = [
    '/link/meet.example/show',
    '/link/connpass.com/event/321',
    '/@organizers',
  ]
  async function expectRows(state: 'curated' | 'author' | 'absent') {
    for (const path of pages) {
      const response = await server.fetch(new Request(TEST_ORIGIN + path), env)
      const html = await response.text()
      expect(html.includes('Curated title'), path).toBe(state === 'curated')
      expect(html.includes('Curated speaker'), path).toBe(state === 'curated')
      expect(html.includes('Author keynote'), path).toBe(state === 'author')
      expect(html.includes('href="' + canonical + '"'), path).toBe(
        state === 'author',
      )
      if (state !== 'absent') expect(response.status, path).toBe(200)
    }
  }
  await expectRows('curated')
  await seedDeck(database, 'claim')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title) VALUES (?,?,?,?)',
    )
    .bind('claim', key, key, 'Author keynote')
    .run()
  await expectRows('absent')
  expect(
    await listManagedMeetingTalks(database, 1, '722500', meeting),
  ).toHaveLength(1)
  for (const value of [11, null, 13]) {
    await database
      .prepare('UPDATE external_slides SET published_at=? WHERE deck_id=?')
      .bind(value, 'claim')
      .run()
    await expectRows(value === null ? 'absent' : 'author')
  }
  await database
    .prepare('UPDATE decks SET deleted_at=14 WHERE id=?')
    .bind('claim')
    .run()
  await expectRows('curated')
})
