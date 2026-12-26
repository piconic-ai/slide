import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { withoutBfMarks } from '../site/test-bf-marks'
import { gatheringHead, gatheringSlides } from '../links/test-gathering-page'
import { blocks, communities, events, relatedLinks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { listEventCommunities } from './event-communities-store'
import { checkCommunityLinks } from './link-rules'
import { readCommunityTalks } from './page-store'
import { listCommunityEventIds, replaceCommunityLinks } from './store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let owner = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  owner = await signIn(env)
  await seedPublic(db, 'talk', 100, 'Talk')
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://kanagawapm.connpass.com/event/410635/',
    title: 'Kanagawa.pm #3',
  })
})
afterAll(() => platform.dispose())

const eventId = async () =>
  (await orm
    .select()
    .from(events)
    .where(eq(events.key, 'https://connpass.com/event/410635'))
    .get())!.id
// Where the event's page is (F45-AC9).
const EVENT_PAGE = '/link/connpass.com/event/410635'
const flat = async (path: string, cookie = '') =>
  (
    await (
      await server.fetch(
        new Request(`${TEST_ORIGIN}${path}`, {
          headers: cookie ? { Cookie: cookie } : {},
        }),
        env,
      )
    ).text()
  ).replace(/\s+/g, ' ')

test.each([
  ['no cover, with its initial for a logo', {}, 'K'],
  ['a cover and a logo of its own', { cover_at: 1234, logo_at: 4321 }, ''],
] as const)(
  'F45-AC55: Given an event in a community with %s, When its page opens, Then its logo and its name, which leads to it, stand over the heading, and no cover',
  async (_, images, initial) => {
    await seedCommunity(db, {
      id: 77,
      handle: 'kanagawapm',
      name: 'Kanagawa.pm',
      links: ['https://kanagawapm.connpass.com/'],
    })
    await orm.update(communities).set({ color: 'green', ...images })
    const body = await flat(EVENT_PAGE)
    expect(gatheringHead(body)).toMatchObject({
      heading: 'Kanagawa.pm #3',
      whose: `${initial}Kanagawa.pm`,
      community: '/@kanagawapm',
      ways: [{ text: 'リンク先を見る ↗' }],
    })
    const logo = /<(?:span|img) class="community-logo[^>]*>/.exec(body)![0]
    expect(logo).toContain(
      initial ? 'tone-green' : 'src="/communities/77/logo?v=4321"',
    )
    expect(body.indexOf(logo)).toBeLessThan(body.indexOf('<h1'))
    expect(body).not.toMatch(/cover-pattern|cover-image|\/cover\?v=/)
  },
)

test('F45-AC57: Given an event in no community, When its page opens in either language, Then the way to make one stays and no community shows', async () => {
  const link = '/communities/new?link=https%3A%2F%2Fkanagawapm.connpass.com%2F'
  expect(gatheringHead(await flat(EVENT_PAGE))).toMatchObject({
    whose: 'コミュニティは、まだありません',
    community: null,
    ways: [
      { text: 'コミュニティを作る', href: link },
      { text: 'リンク先を見る ↗' },
    ],
  })
  const { whose, ways } = gatheringHead(
    await (
      await server.fetch(
        new Request(TEST_ORIGIN + EVENT_PAGE, {
          headers: { 'Accept-Language': 'en' },
        }),
        env,
      )
    ).text(),
  )
  expect(whose).toBe('No community yet')
  expect(ways.map(({ text }) => text)).toEqual([
    'Create a community',
    'View source ↗',
  ])
})

test('F29-AC29: Given a deck’s event in a community, When its editing page opens, Then the row of the link says it is listed on the community’s page', async () => {
  await seedCommunity(db, {
    id: 77,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
  })
  const body = await flat('/my/slides/talk', owner)
  expect(body).toContain('Kanagawa.pm のページに並びます。')
})

test('Given an event in two communities, When it is shown, Then the one whose link was added first is used', async () => {
  // A deck keeps one link to an event (F27-AC44): the other group is on another.
  await seedPublic(db, 'other', 200, 'Other')
  await seedTalkLink(db, {
    deckId: 'other',
    url: 'https://yokohama.connpass.com/event/410635/',
  })
  await seedCommunity(db, {
    id: 2,
    handle: 'yokohama',
    links: ['https://yokohama.connpass.com/'],
    creator: 'y',
  })
  await seedCommunity(db, {
    id: 1,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
  const id = await eventId()
  expect((await listEventCommunities(db, [id])).get(id)?.handle).toBe(
    'yokohama',
  )
})

test('Given no event or an event in none, When communities are asked for, Then none come', async () => {
  expect(await listEventCommunities(db, [])).toEqual(new Map())
  expect(await listEventCommunities(db, [await eventId()])).toEqual(new Map())
})

test('F45-AC15: F32-AC22: Given a reader who blocked the author of a talk, When they open the event page, Then the talk is in neither the list nor the count; others still see it', async () => {
  await signIn(env, 'bob', { id: '2' })
  await seedPublic(db, 'reply', 200, 'Bob talk', '2')
  await seedTalkLink(db, {
    deckId: 'reply',
    url: 'https://kanagawapm.connpass.com/event/410635/',
    owner: '2',
  })
  await orm
    .insert(blocks)
    .values({ blocker_user_id: OWNER_ID, blocked_user_id: '2', created_at: 1 })
  const path = EVENT_PAGE
  const mine = await flat(path, owner)
  expect(mine).not.toContain('Bob talk')
  expect(gatheringSlides(mine)).toHaveLength(1)
  const theirs = await flat(path)
  expect(theirs).toContain('Bob talk')
  expect(gatheringSlides(theirs)).toHaveLength(2)
})

test('Given the group’s address only on a private deck and a public talk without a group, When the event page opens, Then no community shows', async () => {
  await seedCommunity(db, {
    id: 9,
    handle: 'hono',
    name: 'Hono',
    links: ['https://hono.connpass.com/'],
  })
  await seedDeck(db, 'secret')
  await seedTalkLink(db, {
    deckId: 'secret',
    url: 'https://hono.connpass.com/event/5/',
  })
  await seedPublic(db, 'open', 300, 'Open talk')
  await seedTalkLink(db, {
    deckId: 'open',
    url: 'https://connpass.com/event/5/',
  })
  const id = (await orm
    .select()
    .from(events)
    .where(eq(events.key, 'https://connpass.com/event/5'))
    .get())!.id
  const body = await flat('/link/connpass.com/event/5')
  expect(body).toContain('Open talk')
  expect(body).not.toContain('href="/@hono"')
  expect((await listEventCommunities(db, [id])).size).toBe(0)
})

/** The slugs on the community's tab of slides, as anyone sees it. */
const slidesOf = async (communityId: number) =>
  (await readCommunityTalks(db, communityId, null)).slides
    .map((talk) => talk.slug)
    .sort()
/** Public slides, each with one related link of the kind given. */
async function seedLinked(
  links: Readonly<Record<string, readonly [url: string, kind: string]>>,
) {
  for (const [deckId, [url, kind]] of Object.entries(links)) {
    await seedPublic(db, deckId, 200, deckId)
    await seedTalkLink(db, { deckId, url, kind: kind as 'article' })
  }
}

test('F30-AC65: Given links of every kind written before the community was made, When a community holds their host, Then the slides whose link was written with that very host are in it: not `www.`, not a subdomain, not a link kept without its host', async () => {
  await seedLinked({
    article: ['https://example.com/post', 'article'],
    video: ['https://example.com/watch?v=1', 'video'],
    upper: ['https://EXAMPLE.com:8443/Upper', 'other'],
    dotted: ['https://example.com./dotted', 'other'],
    www: ['https://www.example.com/post', 'article'],
    sub: ['https://blog.example.com/post', 'article'],
    longer: ['https://example.com.evil.test/post', 'other'],
    hostless: ['https://example.com/hostless', 'other'],
    meetup: ['https://example.com/meetup', 'event'],
  })
  // As a row the Worker before the column added.
  await orm
    .update(relatedLinks)
    .set({ link_host: null })
    .where(eq(relatedLinks.deck_id, 'hostless'))
  await seedDeck(db, 'draft')
  await seedTalkLink(db, { deckId: 'draft', url: 'https://example.com/draft' })
  await seedCommunity(db, {
    id: 5,
    handle: 'example',
    links: ['https://example.com/'],
  })
  expect(await slidesOf(5)).toEqual([
    'article',
    'dotted',
    'meetup',
    'upper',
    'video',
  ])
  expect(await listCommunityEventIds(db, 5)).toHaveLength(1)
})

test('F30-AC66: Given slides in a community by a link that is no event, When the community lets go of that link, Then they leave it, and come back with the link', async () => {
  await seedLinked({ article: ['https://example.com/post', 'article'] })
  await seedCommunity(db, {
    id: 5,
    handle: 'example',
    links: ['https://example.com/'],
  })
  const replace = async (urls: readonly string[]) => {
    const links = checkCommunityLinks(urls)
    if (!links.ok) throw new Error('bad links')
    await replaceCommunityLinks(db, {
      communityId: 5,
      links: links.links,
      now: 2000,
    })
  }
  expect(await slidesOf(5)).toEqual(['article'])
  await replace(['https://other.example/'])
  expect(await slidesOf(5)).toEqual([])
  await replace(['https://other.example/', 'https://example.com/'])
  expect(await slidesOf(5)).toEqual(['article'])
})

test('F30-AC16: Given a connpass address without a group, kept as an event or as another kind, When a community holds a group, Then neither slide is in it, and no community may hold connpass.com', async () => {
  await seedLinked({
    asEvent: ['https://connpass.com/event/5/', 'event'],
    asOther: ['https://connpass.com/event/6/', 'other'],
  })
  await seedCommunity(db, {
    id: 9,
    handle: 'hono',
    links: ['https://hono.connpass.com/'],
  })
  expect(await slidesOf(9)).toEqual([])
  expect(checkCommunityLinks(['https://connpass.com/']).ok).toBe(false)
})

test('F30-AC21: F30-AC68: Given one slide with links to two events of a community and links that are no event, When the community is read, Then each link is listed as its page gathers it, the newest first, and the slide once among the slides', async () => {
  await seedCommunity(db, {
    id: 77,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/', 'https://example.com/'],
  })
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://kanagawapm.connpass.com/event/2/',
  })
  await seedLinked({ article: ['https://example.com/post', 'article'] })
  // The same address as the other slide's, with a query that is dropped.
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://example.com/post?utm_source=x',
    kind: 'other',
    title: 'Later title',
  })
  const listed = async (id: number) =>
    (await readCommunityTalks(db, id, null)).links.map((link) => [
      link.url,
      link.firstTitle,
      ...link.talks.map((talk) => talk.slug),
    ])
  // One author alone is listed (F45-AC4). All went public at one time: the
  // newer event leads, and the links that are no event follow.
  expect(await listed(77)).toEqual([
    ['https://connpass.com/event/2/', null, 'talk'],
    ['https://connpass.com/event/410635/', 'Kanagawa.pm #3', 'talk'],
    ['https://example.com/post', 'Later title', 'article', 'talk'],
  ])
  const read = await readCommunityTalks(db, 77, null)
  expect(read.slides.map((talk) => talk.slug)).toEqual(['article', 'talk'])
})
