import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { addExternalTalk } from '../communities/external-talk-store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { readLinkCard } from './link-card-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const group = 'group.connpass.com'
const eventUrl = `https://${group}/event/42/`
const eventRest = 'connpass.com/event/42'
const community = { id: 77, handle: 'readers', name: 'Readers' }
const addCommunity = () =>
  seedCommunity(db, { ...community, links: [`https://${group}/`] })

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await signIn(testEnv(platform.env))
})
afterAll(() => platform.dispose())

test('F45-AC50: Given a community event, When its card is read, Then it carries the community and event page heading', async () => {
  await addCommunity()
  await seedPublic(db, 'talk', 100, 'Talk')
  await seedTalkLink(db, {
    deckId: 'talk',
    url: eventUrl,
    title: 'Reading meetup',
  })
  expect(await readLinkCard(db, eventRest)).toMatchObject({
    community,
    label: 'Reading meetup',
  })
})

test('F45-AC50: Given gathered articles on a community host, When their card is read, Then its label is the first saved title', async () => {
  await addCommunity()
  const rest = `${group}/notes`
  for (const [deckId, title] of [
    ['untitled', ''],
    ['first', 'Reading notes'],
    ['later', 'More notes'],
  ] as const) {
    await seedPublic(db, deckId, 100, deckId)
    await seedTalkLink(db, {
      deckId,
      url: `https://${rest}`,
      kind: 'article',
      title,
    })
  }
  expect(await readLinkCard(db, rest)).toMatchObject({
    community,
    label: 'Reading notes',
  })
})

test('F45-AC50: Given only an external talk at a group event, When its canonical page card is read, Then it carries the community that added the talk', async () => {
  await addCommunity()
  const added = await addExternalTalk(db, {
    communityId: community.id,
    addedBy: OWNER_ID,
    now: 100,
    meetingUrl: eventUrl,
    url: 'https://slides.example/talk',
    presenter: 'Reader',
    title: 'External talk',
    playerUrl: null,
  })
  expect(added.kind).toBe('added')
  expect(await readLinkCard(db, eventRest)).toMatchObject({
    community,
    label: 'connpass https://connpass.com/event/42/',
  })
})

test('F45-AC51: Given a public event outside any community, When its shown page is read, Then it has no card', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await seedTalkLink(db, { deckId: 'talk', url: eventUrl })
  expect(await readLinkCard(db, eventRest)).toBeNull()
})

test.each([
  ['missing', 'example.com/nobody-added'],
  ['refused', 'example.com:99999/a'],
  ['moved', `${group}/event/42/`],
])(
  'F45-AC51: Given a %s address, When its card is read, Then it returns null',
  async (_, rest) => {
    await addCommunity()
    await seedPublic(db, 'talk', 100, 'Talk')
    await seedTalkLink(db, { deckId: 'talk', url: eventUrl })
    expect(await readLinkCard(db, rest)).toBeNull()
  },
)

test('F45-AC50: Given a community page without a title, When its card is read, Then its label contains the site and URL', async () => {
  await addCommunity()
  await seedPublic(db, 'talk', 100, 'Talk')
  await seedTalkLink(db, { deckId: 'talk', url: eventUrl })
  expect(await readLinkCard(db, eventRest)).toMatchObject({
    community,
    label: 'connpass https://connpass.com/event/42/',
  })
})
