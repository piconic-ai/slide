import { compactCardNames } from '../site/test-compact-cards'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  blocks,
  communityLinks,
  decks,
  events,
  externalSlides,
  mutes,
  relatedLinks,
  suspensions,
} from '../db/schema'
import { seedTalkLink } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import { addExternalTalk } from '../communities/external-talk-store'
import {
  resetCommunities,
  seedCommunity,
} from '../communities/test-communities'
import {
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { eventRefOf } from '../events/event-url'
import { linkPagePath } from './link-address'
import {
  gatheringHead,
  gatheringSlides,
  gatheringWords,
} from './test-gathering-page'
import { listLinks, setLinkKind } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let owner = ''
let bob = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  owner = await signIn(env)
  bob = await signIn(env, 'bob', { id: '2' })
})
afterAll(() => platform.dispose())

const add = (
  deck: string,
  url: string,
  title = '',
  cookie = owner,
  kind = '',
) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/${deck}/links`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        url,
        title,
        ...(kind && { kind }),
      }).toString(),
    }),
    env,
  )
type Headers = Record<string, string>
const get = (path: string, headers: Headers = {}) =>
  server.fetch(new Request(`${TEST_ORIGIN}${path}`, { headers }), env)
/** Opens a page; `/events/:id` is followed to the page it moved to. */
const open = async (path: string, headers: Headers = {}) => {
  const response = await get(path, headers)
  const moved = response.status === 301 && response.headers.get('location')
  return moved ? get(moved, headers) : response
}
const flat = async (path: string, headers: Headers = {}) =>
  (await (await open(path, headers)).text()).replace(/\s+/g, ' ')
const EN = { 'Accept-Language': 'en' }
const eventIdOf = async (key: string) =>
  (await orm.select().from(events).where(eq(events.key, key)).get())?.id
const KANAGAWA = 'https://kanagawapm.connpass.com/event/410635/'
const KANAGAWA_KEY = 'https://connpass.com/event/410635'
const KANAGAWA_PAGE = '/link/connpass.com/event/410635'

test('F45-AC3: F45-AC6: Given public slides of two authors with links to one event, written differently, When its page of links opens, Then both are listed', async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await seedPublic(db, 'reply', 200, 'Bob talk', '2')
  await add('talk', KANAGAWA, 'Kanagawa.pm #3')
  await add('reply', `${KANAGAWA}?utm_source=x`, '', bob)
  const response = await get(KANAGAWA_PAGE)
  expect(response.status).toBe(200)
  const body = (await response.text()).replace(/\s+/g, ' ')
  expect(compactCardNames(body)).toEqual(['Bob talk', 'Owner talk'])
  expect(body).toContain('href="/@owner/talk"')
  expect(body).toContain('href="/@bob/reply"')
  expect(await orm.select().from(events).all()).toHaveLength(1)
})

test('F45-AC1: F45-AC14: Given slides of two authors published at different times, When the page of links opens, Then they come newest first', async () => {
  await seedPublic(db, 'old', 100, 'Old')
  await seedPublic(db, 'new', 300, 'New')
  await seedPublic(db, 'mid', 200, 'Mid', '2')
  for (const deck of ['old', 'new']) await add(deck, KANAGAWA)
  await add('mid', KANAGAWA, '', bob)
  expect(compactCardNames(await flat(KANAGAWA_PAGE))).toEqual([
    'New',
    'Mid',
    'Old',
  ])
})

test('Given a gathering of external slides, of public ones as well, and of one without a cover before them, When its page opens, Then its first cover alone is asked for at once, ahead of the others', async () => {
  /** How the browser is told to ask for each cover, in order. */
  const asked = async () =>
    [...(await flat(KANAGAWA_PAGE)).matchAll(/<img data-cover[^>]*>/g)].map(
      ([tag]) => tag.match(/(?:loading|fetchpriority)="\w+"/g)?.join(' '),
    )
  await seedCommunity(db, {
    id: 1,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
  })
  for (const n of [1, 2])
    await addExternalTalk(db, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: n,
      meetingUrl: KANAGAWA,
      url: `https://slides.example/${n}`,
      title: `Elsewhere ${n}`,
      presenter: '',
      playerUrl: null,
    })
  const first = 'fetchpriority="high"'
  const later = 'loading="lazy"'
  expect(await asked()).toEqual([first, later])
  for (const deck of ['talk', 'other']) {
    await seedPublic(db, deck, 100, deck)
    await add(deck, KANAGAWA)
  }
  expect(await asked()).toEqual([first, later, later, later])
  // One that its author has on another site has no picture yet, and no address.
  await seedDeck(db, 'away')
  await seedTalkLink(db, { deckId: 'away', url: KANAGAWA })
  await orm.insert(externalSlides).values({
    deck_id: 'away',
    source_url: 'https://slides.example/away',
    normalized_url: 'slides.example/away',
    title: 'Away',
    published_at: 900,
  })
  expect(await asked()).toEqual([later, first, later, later, later])
})

test('F45-AC14: Given one deck with two links to the same event, When the page opens, Then it is listed once and counted once', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', KANAGAWA)
  await add('talk', 'https://connpass.com/event/410635/')
  const body = await flat(KANAGAWA_PAGE)
  expect(compactCardNames(body)).toEqual(['Talk'])
  expect(gatheringSlides(body)).toHaveLength(1)
})

test('F45-AC14: F45-AC9: Given a draft, a paused and a taken-down slide in an event, When its page of links and its number open, Then both are not found; once one is public, only that one is listed', async () => {
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await seedPublic(db, 'paused', 100, 'Paused')
  await seedPublic(db, 'hidden', 100, 'Hidden')
  for (const deck of ['draft', 'paused', 'hidden']) await add(deck, KANAGAWA)
  await orm
    .update(decks)
    .set({ public_deployment_id: null, paused_at: 5 })
    .where(eq(decks.id, 'paused'))
  await orm
    .update(decks)
    .set({ hidden_at: 5, hidden_reason: 'x', hidden_by: 'op@example.com' })
    .where(eq(decks.id, 'hidden'))
  const id = await eventIdOf(KANAGAWA_KEY)
  expect((await get(KANAGAWA_PAGE)).status).toBe(404)
  expect((await get(`/events/${id}`)).status).toBe(404)
  await seedPublic(db, 'public', 100, 'Public')
  await add('public', KANAGAWA)
  const body = await flat(KANAGAWA_PAGE)
  expect(compactCardNames(body)).toEqual(['Public'])
  expect(gatheringSlides(body)).toHaveLength(1)
})

test('F45-AC14: Given an event with slides of a suspended author and another, When its page opens, Then the suspended author’s is neither listed nor counted; with that author alone, there is no page', async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await seedPublic(db, 'reply', 200, 'Bob talk', '2')
  await add('talk', KANAGAWA)
  await add('reply', KANAGAWA, '', bob)
  await add('reply', 'https://luma.com/alone', '', bob)
  await orm.insert(suspensions).values({
    user_id: '2',
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  const body = await flat(KANAGAWA_PAGE)
  expect(compactCardNames(body)).toEqual(['Owner talk'])
  expect(gatheringSlides(body)).toHaveLength(1)
  expect((await get('/link/luma.com/alone')).status).toBe(404)
})

test.each([
  '/events/999',
  '/events/abc',
  '/events/0',
  '/events/1e3',
  '/events/-1',
])(
  'F45-AC9: Given %s, which names no event, When it opens, Then it is not found',
  async (path) => {
    expect((await get(path)).status).toBe(404)
  },
)

test('F45-AC41: F45-AC9: Given an event with one talk, When the link is removed, Then its page of links is the page of no gathering and its number is not found', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', KANAGAWA)
  const id = await eventIdOf(KANAGAWA_KEY)
  expect((await get(KANAGAWA_PAGE)).status).toBe(200)
  const [link] = await listLinks(db, 'talk')
  await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/talk/links/${link!.id}/delete`, {
      method: 'POST',
      headers: { Cookie: owner, Origin: TEST_ORIGIN },
    }),
    env,
  )
  const gone = await get(KANAGAWA_PAGE)
  expect(gone.status).toBe(404)
  expect(await gone.text()).toContain('この URL の集まりは、まだありません')
  expect((await get(`/events/${id}`)).status).toBe(404)
})

test('F45-AC56: F45-AC30: Given an event, When its page opens, Then the source button is rel="noopener nofollow ugc" and asks the reader to check the address', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', `${KANAGAWA}?utm_source=x#top`)
  const body = await flat(KANAGAWA_PAGE)
  expect(body).toContain(
    `<a class="button-secondary" href="${KANAGAWA}" rel="noopener nofollow ugc" data-link-check="" aria-haspopup="dialog">リンク先を見る ↗</a>`,
  )
  expect(body).toContain('aria-labelledby="link-check-title"')
  expect(await flat(KANAGAWA_PAGE, EN)).toContain('>View source ↗</a')
})

test('F45-AC56: Given an event of another site, When its page opens, Then the source button opens the original address', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  const added = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/talk/links`, {
      method: 'POST',
      headers: {
        Cookie: owner,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        url: 'https://example.com/conf',
        kind: 'event',
      }),
    }),
    env,
  )
  expect(added.status).toBe(303)
  const body = await flat('/link/example.com/conf')
  expect(gatheringHead(body).heading).toBe(
    'example.com https://example.com/conf',
  )
  expect(sourceOf(body)).toBe('https://example.com/conf')
  expect(body).toContain('>リンク先を見る ↗</a')
})

const sourceOf = (body: string) =>
  /<a class="button-secondary" href="([^"]*)" rel="noopener nofollow ugc"/.exec(
    body,
  )?.[1]

test.each([
  [
    'a group',
    [
      'https://kanagawapm.connpass.com/event/410635/',
      'https://perl.connpass.com/event/410635/',
    ],
    'https://kanagawapm.connpass.com/event/410635/',
  ],
  [
    'no group',
    ['https://connpass.com/event/410635/', KANAGAWA],
    'https://connpass.com/event/410635/',
  ],
  [
    'a group in capitals, a query and leading zeros',
    [
      'https://KanagawaPM.Connpass.com/event/0410635?utm_source=x#top',
      'https://perl.connpass.com/event/410635/',
    ],
    'https://kanagawapm.connpass.com/event/410635/',
  ],
])(
  'F45-AC42: Given links to one connpass event whose first saved one names %s, When its page opens, Then it leads to the event under that first link’s group, or under none',
  async (_, links, source) => {
    await seedPublic(db, 'first', 100, 'First')
    await seedPublic(db, 'second', 200, 'Second', '2')
    await add('first', links[0]!)
    await add('second', links[1]!, '', bob)
    const id = await eventIdOf(KANAGAWA_KEY)
    expect(sourceOf(await flat(`/events/${id}`))).toBe(source)
  },
)

test('F45-AC42: Given the first saved link of a connpass event is on a draft, When the event page opens, Then it follows the oldest link on a public slide instead', async () => {
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('draft', 'https://perl.connpass.com/event/410635/')
  await add('talk', KANAGAWA)
  const id = await eventIdOf(KANAGAWA_KEY)
  expect(sourceOf(await flat(`/events/${id}`))).toBe(KANAGAWA)
})

test('F45-AC42: Given three links to one connpass event, When the first saved one is removed and then the next, Then the page follows the oldest link left each time', async () => {
  // One deck keeps one link to an event (F27-AC44), so each is on its own.
  await seedPublic(db, 'a', 100, 'A')
  await seedPublic(db, 'b', 200, 'B')
  await seedPublic(db, 'c', 300, 'C')
  await add('a', 'https://perl.connpass.com/event/410635/')
  await add('b', 'https://connpass.com/event/410635/')
  await add('c', KANAGAWA)
  const id = await eventIdOf(KANAGAWA_KEY)
  const page = async () => sourceOf(await flat(`/events/${id}`))
  const remove = async (deck: string) => {
    const [link] = await listLinks(db, deck)
    await server.fetch(
      new Request(`${TEST_ORIGIN}/my/slides/${deck}/links/${link!.id}/delete`, {
        method: 'POST',
        headers: { Cookie: owner, Origin: TEST_ORIGIN },
      }),
      env,
    )
  }
  expect(await page()).toBe('https://perl.connpass.com/event/410635/')
  await remove('a')
  expect(await page()).toBe('https://connpass.com/event/410635/')
  await remove('b')
  expect(await page()).toBe(KANAGAWA)
})

test('F45-AC55: F45-AC56: Given an event of no community, When its page opens, Then it has its heading, the way to its own page and its slides, and no word of a community, a count, a date or a place', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', 'https://luma.com/abcd1234', 'Hono Night #5')
  const body = await flat(
    `/events/${await eventIdOf('https://luma.com/abcd1234')}`,
  )
  expect(gatheringHead(body)).toMatchObject({
    heading: 'Hono Night #5',
    whose: '',
    ways: [{ text: 'リンク先を見る ↗' }],
  })
  expect(gatheringWords(body)).toBe('リンク先を見る ↗Hono Night #5Talkowner')
  expect(body).toContain('<title>Hono Night #5')
})

test('F45-AC10: Given an event whose links have no title, When its page opens, in either language, Then its heading is the site and the address', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', KANAGAWA)
  for (const headers of [{}, EN])
    expect(gatheringHead(await flat(KANAGAWA_PAGE, headers)).heading).toBe(
      'connpass https://connpass.com/event/410635/',
    )
})

test('F45-AC10: Given titled links on a draft, then on two public slides, When the page opens, Then the heading is the first title saved on a public slide; once that link is removed, the next', async () => {
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await seedPublic(db, 'none', 100, 'None')
  await seedPublic(db, 'first', 200, 'First')
  await seedPublic(db, 'second', 300, 'Second', '2')
  await add('draft', KANAGAWA, 'Draft title')
  await add('none', KANAGAWA)
  await add('first', KANAGAWA, 'First title')
  await add('second', KANAGAWA, 'Second title', bob)
  expect(
    (await orm.select().from(events).get())?.name,
    'the event keeps no name',
  ).toBeNull()
  const body = await flat(KANAGAWA_PAGE)
  expect(gatheringHead(body).heading).toBe('First title')
  expect(body).toContain('<title>First title')
  expect(body).not.toContain('Draft title')
  const [link] = await listLinks(db, 'first')
  await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/first/links/${link!.id}/delete`, {
      method: 'POST',
      headers: { Cookie: owner, Origin: TEST_ORIGIN },
    }),
    env,
  )
  expect(gatheringHead(await flat(KANAGAWA_PAGE)).heading).toBe('Second title')
})

test('F45-AC11: Given an event with a name kept from before, When its page opens, Then the name is the heading, whatever titles its links have', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', KANAGAWA, 'A title')
  await orm.update(events).set({ name: 'Kanagawa.pm #3 (fixed)' })
  expect(gatheringHead(await flat(KANAGAWA_PAGE)).heading).toBe(
    'Kanagawa.pm #3 (fixed)',
  )
})

test('F45-AC57: Given events of a connpass group, a Doorkeeper group, connpass with no group and Luma, When their pages open, Then only the grouped ones offer to make the community with the group page filled in', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  const cases = [
    [KANAGAWA, KANAGAWA_KEY, 'https://kanagawapm.connpass.com/'],
    [
      'https://rubykaigi.doorkeeper.jp/events/1',
      'https://rubykaigi.doorkeeper.jp/events/1',
      'https://rubykaigi.doorkeeper.jp/',
    ],
    ['https://connpass.com/event/7/', 'https://connpass.com/event/7', null],
    ['https://luma.com/x1', 'https://luma.com/x1', null],
  ] as const
  for (const [url] of cases) await add('talk', url)
  for (const [, key, group] of cases) {
    const body = await flat(`/events/${await eventIdOf(key)}`)
    const { whose, ways } = gatheringHead(body)
    const source = { text: 'リンク先を見る ↗' }
    if (group === null) {
      expect({ whose, ways }).toMatchObject({ whose: '', ways: [source] })
      continue
    }
    expect({ whose, ways }).toMatchObject({
      whose: 'コミュニティは、まだありません',
      ways: [
        {
          text: 'コミュニティを作る',
          href: `/communities/new?link=${encodeURIComponent(group)}`,
        },
        source,
      ],
    })
  }
})

test('F45-AC19: Given fetch watched, When a page of links opens, in each language and from the number of its event, Then nothing is fetched', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', KANAGAWA)
  const id = await eventIdOf(KANAGAWA_KEY)
  const fetched = vi.spyOn(globalThis, 'fetch')
  try {
    expect((await get(KANAGAWA_PAGE)).status).toBe(200)
    expect((await get(KANAGAWA_PAGE, EN)).status).toBe(200)
    expect((await get(`/events/${id}`)).status).toBe(301)
    expect(fetched).not.toHaveBeenCalled()
  } finally {
    fetched.mockRestore()
  }
})

test('F45-AC3: Given an event title with HTML, When its page opens, Then it is escaped', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await add('talk', KANAGAWA, '<script>alert(1)</script>')
  const body = await flat(`/events/${await eventIdOf(KANAGAWA_KEY)}`)
  expect(body).not.toContain('<script>alert(1)')
  expect(body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
})

test("F19-AC2: Given a viewer who muted one author of an event, When they open its page, Then that author's talk is left out and not counted, and others still see it", async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await seedPublic(db, 'reply', 200, 'Bob talk', '2')
  await add('talk', KANAGAWA)
  await add('reply', KANAGAWA, '', bob)
  await orm
    .insert(mutes)
    .values({ muter_user_id: '722500', muted_user_id: '2', created_at: 1 })
  const id = await eventIdOf(KANAGAWA_KEY)
  const asOwner = await flat(`/events/${id}`, { Cookie: owner })
  expect(compactCardNames(asOwner)).toEqual(['Owner talk'])
  expect(gatheringSlides(asOwner)).toHaveLength(1)
  expect(compactCardNames(await flat(`/events/${id}`))).toEqual([
    'Bob talk',
    'Owner talk',
  ])
})

test('F45-AC57: Given one connpass number added under two groups, When its page opens, Then it offers no community; with only one group left, it offers that group', async () => {
  await seedPublic(db, 'a', 100, 'A')
  await seedPublic(db, 'b', 200, 'B')
  await add('a', 'https://evil.connpass.com/event/410635/')
  await add('b', KANAGAWA)
  const id = await eventIdOf(KANAGAWA_KEY)
  const both = await flat(`/events/${id}`)
  expect(gatheringHead(both)).toMatchObject({
    whose: '',
    ways: [{ text: 'リンク先を見る ↗' }],
  })
  const [link] = await listLinks(db, 'a')
  await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/a/links/${link!.id}/delete`, {
      method: 'POST',
      headers: { Cookie: owner, Origin: TEST_ORIGIN },
    }),
    env,
  )
  const one = await flat(`/events/${id}`)
  expect(one).toContain(
    `href="/communities/new?link=${encodeURIComponent('https://kanagawapm.connpass.com/')}"`,
  )
})

test('F45-AC57: Given a group written only on a draft slide, When the event page opens, Then that group is not offered', async () => {
  await seedPublic(db, 'talk', 100, 'Talk')
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await add('talk', 'https://connpass.com/event/410635/')
  await add('draft', KANAGAWA)
  const body = await flat(`/events/${await eventIdOf(KANAGAWA_KEY)}`)
  expect(gatheringHead(body)).toMatchObject({
    whose: '',
    ways: [{ text: 'リンク先を見る ↗' }],
  })
  expect(body).not.toContain('kanagawapm')
})

test("F32-AC22: F45-AC15: Given a viewer who blocked one author, When they open pages of links, Then that author's slides are left out and not counted, a page of that author alone still answers 200 with none, and others see them all", async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await seedPublic(db, 'reply', 200, 'Bob talk', '2')
  await seedPublic(db, 'solo', 300, 'Bob solo', '2')
  await add('talk', KANAGAWA)
  await add('reply', KANAGAWA, '', bob)
  await add('solo', 'https://perl.connpass.com/event/999/', '', bob)
  const SOLO_PAGE = '/link/connpass.com/event/999'
  await orm
    .insert(blocks)
    .values({ blocker_user_id: '722500', blocked_user_id: '2', created_at: 1 })

  const asOwner = await flat(KANAGAWA_PAGE, { Cookie: owner })
  expect(compactCardNames(asOwner)).toEqual(['Owner talk'])
  expect(gatheringSlides(asOwner)).toHaveLength(1)
  const alone = await get(SOLO_PAGE, { Cookie: owner })
  expect(alone.status).toBe(200)
  const none = (await alone.text()).replace(/\s+/g, ' ')
  expect(compactCardNames(none)).toEqual([])
  expect(gatheringSlides(none)).toHaveLength(0)
  // The number of the event leads there for the blocker as for anyone.
  const solo = await eventIdOf('https://connpass.com/event/999')
  const moved = await get(`/events/${solo}`, { Cookie: owner })
  expect([moved.status, moved.headers.get('location')]).toEqual([
    301,
    SOLO_PAGE,
  ])

  expect(compactCardNames(await flat(KANAGAWA_PAGE))).toEqual([
    'Bob talk',
    'Owner talk',
  ])
  expect(compactCardNames(await flat(SOLO_PAGE, { Cookie: bob }))).toEqual([
    'Bob solo',
  ])
})

test.each([
  ['a connpass event', KANAGAWA, KANAGAWA_KEY, KANAGAWA_PAGE],
  [
    'a Luma event written with lu.ma and capitals',
    'https://lu.ma/AbCd1234?utm_source=x',
    'https://luma.com/AbCd1234',
    '/link/luma.com/AbCd1234',
  ],
])(
  'F45-AC9: Given %s with a public slide, When /events/:id opens, Then it moves for good to the page of links of the event, which lists the slide',
  async (_, url, key, page) => {
    await seedPublic(db, 'talk', 100, 'Talk')
    await add('talk', url)
    expect((await orm.select().from(events).get())?.url).toMatch(/^https:/u)
    const moved = await get(`/events/${await eventIdOf(key)}?lang=en`)
    expect(moved.status).toBe(301)
    expect(moved.headers.get('location')).toBe(page)
    expect(compactCardNames(await flat(page))).toEqual(['Talk'])
  },
)

const POST = 'https://example.com/post'
const POST_PAGE = '/link/example.com/post'
const MISSING = 'この URL の集まりは、まだありません'
/** Two public slides, one of each author, newest `reply`. */
const seedTwo = async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await seedPublic(db, 'reply', 200, 'Bob talk', '2')
}
const removeLink = async (deck: string, cookie: string) =>
  server.fetch(
    new Request(
      `${TEST_ORIGIN}/my/slides/${deck}/links/${(await listLinks(db, deck))[0]!.id}/delete`,
      { method: 'POST', headers: { Cookie: cookie, Origin: TEST_ORIGIN } },
    ),
    env,
  )

test('F45-AC1: F45-AC2: F45-AC41: Given a link that is no event, When slides of one author, then of two, carry it and one leaves again, Then its page shows only with two authors, and otherwise answers as an address nobody added', async () => {
  await seedTwo()
  await seedPublic(db, 'more', 300, 'Owner more')
  const nobody = await get(POST_PAGE)
  await add('talk', POST)
  await add('more', `${POST}/`)
  const alone = await get(POST_PAGE)
  expect([nobody.status, alone.status]).toEqual([404, 404])
  const missing = await alone.text()
  expect(missing).toBe(await nobody.text())
  expect(missing).toContain(MISSING)
  expect(missing).not.toContain('Owner')

  await add('reply', POST, 'A post', bob)
  const shown = await get(POST_PAGE)
  expect(shown.status).toBe(200)
  expect(shown.headers.get('x-robots-tag')).toBeNull()
  const body = (await shown.text()).replace(/\s+/g, ' ')
  expect(compactCardNames(body)).toEqual([
    'Owner more',
    'Bob talk',
    'Owner talk',
  ])
  expect(gatheringSlides(body)).toHaveLength(3)
  expect(gatheringHead(body).heading).toBe('A post')
  expect(sourceOf(body)).toBe(POST)
  expect(body).toContain(
    'data-link-check="" aria-haspopup="dialog">リンク先を見る ↗</a',
  )
  expect(gatheringHead(body).whose).toBe('')

  await orm
    .update(decks)
    .set({ public_deployment_id: null, paused_at: 5 })
    .where(eq(decks.id, 'reply'))
  expect(await (await get(POST_PAGE)).text()).toBe(missing)
})

test('F45-AC10: F45-AC42: Given a link of two authors with no title, When the first saved link is removed, Then the heading is the site and the address, and the way out follows the oldest link left', async () => {
  await seedTwo()
  await seedPublic(db, 'third', 300, 'Third', '2')
  await add('talk', `${POST}?a=1&utm_source=x`)
  await add('reply', `https://www.example.com/post/?a=1`, '', bob)
  await add('third', `${POST}?a=1#x`, '', bob)
  const page = '/link/example.com/post?a=1'
  const body = await flat(page)
  expect(gatheringHead(body).heading).toBe(
    'example.com https://example.com/post?a=1',
  )
  expect(sourceOf(body)).toBe(`${POST}?a=1`)
  await removeLink('talk', owner)
  expect((await get(page)).status).toBe(404)
  await seedPublic(db, 'again', 400, 'Again')
  await add('again', `${POST}?a=1`)
  expect(sourceOf(await flat(page))).toBe('https://www.example.com/post/?a=1')
})

test.each([
  [
    'www., a final slash, a tracking query and a fragment (F45-AC23)',
    ['https://www.example.com/post/?utm_source=x&fbclid=1#top'],
    POST,
    POST_PAGE,
  ],
  [
    'the start time of a YouTube video (F45-AC5, F27-AC74)',
    ['https://youtu.be/dQw4w9WgXcQ?t=30', 'https://youtu.be/dQw4w9WgXcQ?t=60'],
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    '/link/youtube.com/watch?v=dQw4w9WgXcQ',
  ],
  [
    'the start of a ニコニコ動画 video (F45-AC5, F27-AC77)',
    ['https://nico.ms/sm9?from=30', 'https://nico.ms/sm9'],
    'https://www.nicovideo.jp/watch/sm9?from=5',
    '/link/nicovideo.jp/watch/sm9',
  ],
  [
    'nothing, in Japanese with an IDN host',
    ['https://例え.jp/日本語?q=あ'],
    'https://xn--r8jz45g.jp/%E6%97%A5%E6%9C%AC%E8%AA%9E?q=%E3%81%82',
    '/link/xn--r8jz45g.jp/%E6%97%A5%E6%9C%AC%E8%AA%9E?q=%E3%81%82',
  ],
  [
    'nothing, at the longest address kept',
    [`https://example.com/${'a'.repeat(1980)}`],
    `https://example.com/${'a'.repeat(1980)}`,
    `/link/example.com/${'a'.repeat(1980)}`,
  ],
])(
  'F45-AC1: Given links of two authors that differ only in %s, When the page opens, Then both slides are on one page, a slide with two such links once',
  async (_, mine, theirs, page) => {
    await seedTwo()
    for (const url of mine) expect((await add('talk', url)).status).toBe(303)
    expect(await listLinks(db, 'talk')).toHaveLength(mine.length)
    await add('reply', theirs, '', bob)
    expect(linkPagePath(theirs)).toBe(page)
    const body = await flat(page)
    expect(compactCardNames(body)).toEqual(['Bob talk', 'Owner talk'])
    expect(gatheringSlides(body)).toHaveLength(2)
  },
)

test('F45-AC23: Given links of two authors that differ in a % form, in a query, or whose key was never kept, When their pages open, Then none is gathered', async () => {
  await seedTwo()
  await add('talk', 'https://example.com/%41')
  await add('reply', 'https://example.com/A', '', bob)
  await add('talk', 'https://example.com/q?a=1')
  await add('reply', 'https://example.com/q?a=2', '', bob)
  await add('talk', 'https://example.com/old')
  await add('reply', 'https://example.com/old', '', bob)
  await orm
    .update(relatedLinks)
    .set({ gather_key: null })
    .where(eq(relatedLinks.url, 'https://example.com/old'))
  for (const path of ['%41', 'A', 'q?a=1', 'q?a=2', 'q', 'old'])
    expect((await get(`/link/example.com/${path}`)).status).toBe(404)
})

test('F45-AC14: F45-AC15: Given a link of two authors, When one is suspended, Then there is no page; When a reader blocked both, Then the page still answers 200 with no slide', async () => {
  await seedTwo()
  await add('talk', POST)
  await add('reply', POST, '', bob)
  const carol = await signIn(env, 'carol', { id: '3' })
  await orm.insert(blocks).values(
    ['722500', '2'].map((blocked) => ({
      blocker_user_id: '3',
      blocked_user_id: blocked,
      created_at: 1,
    })),
  )
  const blocked = await get(POST_PAGE, { Cookie: carol })
  expect(blocked.status).toBe(200)
  const none = (await blocked.text()).replace(/\s+/g, ' ')
  expect(compactCardNames(none)).toEqual([])
  expect(gatheringSlides(none)).toHaveLength(0)
  expect(compactCardNames(await flat(POST_PAGE))).toHaveLength(2)

  await orm.insert(suspensions).values({
    user_id: '2',
    reason: 'test',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  const gone = await get(POST_PAGE, { Cookie: carol })
  expect(gone.status).toBe(404)
  expect(await gone.text()).toContain(MISSING)
})

test('F45-AC35: F45-AC38: F27-AC90: Given one address made an event by one author and added as another kind by two more, When its pages open, Then the page of the event lists all three, and with a query the links are gathered whatever their kind', async () => {
  await seedTwo()
  await seedPublic(db, 'third', 300, 'Carol talk', '3')
  const carol = await signIn(env, 'carol', { id: '3' })
  const PEATIX = 'https://peatix.com/event/123'
  await add('talk', 'https://www.peatix.com/event/123', '', owner, 'event')
  await add('reply', PEATIX, '', bob, 'article')
  await add('third', PEATIX, '', carol, 'other')
  // The event is looked up as written, www. and all; the slides that carry
  // the same address under another kind are listed with it.
  expect(
    compactCardNames(await flat('/link/www.peatix.com/event/123')),
  ).toEqual(['Carol talk', 'Bob talk', 'Owner talk'])
  // No event was written without www.: there the other links are gathered.
  expect(compactCardNames(await flat('/link/peatix.com/event/123'))).toEqual([
    'Carol talk',
    'Bob talk',
  ])
  await add('reply', `${PEATIX}?day=2`, '', bob, 'video')
  await add('third', `${PEATIX}/?day=2`, '', carol, 'other')
  expect(
    compactCardNames(await flat('/link/peatix.com/event/123?day=2')),
  ).toEqual(['Carol talk', 'Bob talk'])
  // Without the event, its path moves to the one of the links of the two.
  await removeLink('talk', owner)
  const moved = await get('/link/www.peatix.com/event/123')
  expect(moved.status).toBe(301)
  expect(moved.headers.get('location')).toBe('/link/peatix.com/event/123')
  expect(compactCardNames(await flat('/link/peatix.com/event/123'))).toEqual([
    'Carol talk',
    'Bob talk',
  ])
})

test('F45-AC37: Given connpass addresses added with another kind, with a query and with leading zeros, When their pages open, Then they are gathered by the key of their event, one slide being enough', async () => {
  await seedTwo()
  await add('talk', 'https://connpass.com/event/7/?foo=1', '', owner, 'other')
  await add('talk', 'https://connpass.com/event/008/', '', owner, 'other')
  await add('reply', 'https://g.connpass.com/event/8/', '', bob, 'article')
  expect(
    (await orm.select().from(events).all()).map((event) => event.key),
  ).toEqual(['https://connpass.com/event/7', 'https://connpass.com/event/8'])
  expect(compactCardNames(await flat('/link/connpass.com/event/7'))).toEqual([
    'Owner talk',
  ])
  const written = await get('/link/connpass.com/event/7/?foo=1')
  expect(written.headers.get('location')).toBe('/link/connpass.com/event/7')
  expect(linkPagePath('https://connpass.com/event/008/')).toBe(
    '/link/connpass.com/event/8',
  )
  expect(compactCardNames(await flat('/link/connpass.com/event/8'))).toEqual([
    'Bob talk',
    'Owner talk',
  ])
})

test('F45-AC38: Given a connpass address kept as another kind without its event, as a row from before the rule, When the page of the event opens, Then the slide is listed with the talks of the event', async () => {
  await seedTwo()
  await add('talk', 'https://connpass.com/event/7/', '', owner)
  await add('reply', 'https://g.connpass.com/event/7', '', bob)
  const [old] = await listLinks(db, 'reply')
  await setLinkKind(db, {
    deckId: 'reply',
    ownerUserId: '2',
    linkId: old!.id,
    kinding: { kind: 'other' },
    now: 1,
  })
  expect(compactCardNames(await flat('/link/connpass.com/event/7'))).toEqual([
    'Bob talk',
    'Owner talk',
  ])
})

/** A public deck of the owner with one link, made an event as the tool does. */
async function seedEventOfAnotherSite(deck: string, name: string, url: string) {
  await seedPublic(db, deck, 100, name)
  await add(deck, url)
  const [link] = await listLinks(db, deck)
  await setLinkKind(db, {
    deckId: deck,
    ownerUserId: OWNER_ID,
    linkId: link!.id,
    kinding: { kind: 'event', event: eventRefOf(url)! },
    now: 1,
  })
}

test('F45-AC9: Given two events of another site that differ only by www., each with its own slide, When /events/:id of each opens, Then each moves to its own page, which lists its own slide', async () => {
  await seedEventOfAnotherSite(
    'with',
    'With www',
    'https://www.example.com/conf',
  )
  await seedEventOfAnotherSite('without', 'Without', 'https://example.com/conf')
  const cases = [
    ['https://www.example.com/conf', '/link/www.example.com/conf', 'With www'],
    ['https://example.com/conf', '/link/example.com/conf', 'Without'],
  ] as const
  for (const [key, page, name] of cases) {
    const moved = await get(`/events/${await eventIdOf(key)}`)
    expect(moved.status).toBe(301)
    expect(moved.headers.get('location')).toBe(page)
    const landed = await get(page)
    expect(landed.status).toBe(200)
    expect(
      compactCardNames((await landed.text()).replace(/\s+/g, ' ')),
    ).toEqual([name])
  }
})

test.each([
  ['https://loom.com/embed/x', '/link/loom.com/embed/x'],
  ['https://vimeo.com/123/abc', '/link/vimeo.com/123/abc'],
])(
  'F45-AC9: Given %s made an event by the tool, When /events/:id opens, Then it moves to %s, which lists the slide',
  async (url, page) => {
    await seedEventOfAnotherSite('talk', 'Talk', url)
    const moved = await get(`/events/${await eventIdOf(url)}`)
    expect(moved.headers.get('location')).toBe(page)
    expect(compactCardNames(await flat(page))).toEqual(['Talk'])
  },
)

test('F45-AC38: Given an event whose public links were written with 101 different queries, When its page of links opens, Then it opens and lists the 101 slides, as the keys do not go to D1 one by one', async () => {
  for (let n = 0; n <= 100; n += 1) {
    await seedPublic(db, `many${n}`, 100 + n, `Many ${n}`)
    await seedTalkLink(db, {
      deckId: `many${n}`,
      url: `https://connpass.com/event/9/?foo=${n}`,
    })
  }
  const response = await get('/link/connpass.com/event/9')
  expect(response.status).toBe(200)
  expect(
    compactCardNames((await response.text()).replace(/\s+/g, ' ')),
  ).toHaveLength(101)
})

test('F45-AC38: Given one address added as an event on one public slide and under other kinds on seven more, When its page of links opens, Then all eight are listed newest first and counted once each', async () => {
  const url = 'https://peatix.com/event/123'
  await seedEventOfAnotherSite('event', 'As event', url)
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    const mine = n % 2 === 1
    await seedPublic(
      db,
      `more${n}`,
      100 + n,
      `More ${n}`,
      mine ? OWNER_ID : '2',
    )
    // Written differently each time: one gathered key all the same.
    await add(`more${n}`, `${url}/?utm_source=${n}`, '', mine ? owner : bob)
  }
  // A draft with the address is the author's own.
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await add('draft', url)
  const response = await get('/link/peatix.com/event/123')
  expect(response.status).toBe(200)
  const body = (await response.text()).replace(/\s+/g, ' ')
  expect(compactCardNames(body)).toEqual([
    'More 7',
    'More 6',
    'More 5',
    'More 4',
    'More 3',
    'More 2',
    'More 1',
    'As event',
  ])
  expect(gatheringSlides(body)).toHaveLength(8)
  // Blocking an author leaves only that author's slides out.
  await orm
    .insert(blocks)
    .values({ blocker_user_id: '2', blocked_user_id: OWNER_ID, created_at: 1 })
  expect(
    compactCardNames(await flat('/link/peatix.com/event/123', { Cookie: bob })),
  ).toEqual(['More 6', 'More 4', 'More 2'])
})

test('F45-AC38: Given one slide with the address as an event and, written with a query, under another kind, When the page opens, Then the slide is listed once', async () => {
  await seedEventOfAnotherSite('both', 'Both', 'https://peatix.com/event/123')
  await add('both', 'https://youtube.com/watch?v=abc')
  await seedPublic(db, 'video', 200, 'Video', '2')
  await add('video', 'https://youtube.com/watch?v=abc&t=5', '', bob)
  // The video is no event: its page gathers both slides, the event's only one.
  expect(compactCardNames(await flat('/link/youtube.com/watch?v=abc'))).toEqual(
    ['Video', 'Both'],
  )
  expect(compactCardNames(await flat('/link/peatix.com/event/123'))).toEqual([
    'Both',
  ])
})

test('F45-AC4: F45-AC55: F29-AC29: Given a link that is no event on one author’s slide, When a community holds the host it was written with, Then its page shows with the community over its heading, the slide’s own pages lead to it, and without the community it is gone again', async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await seedPublic(db, 'www', 200, 'Owner www')
  await add('talk', POST, 'A post', owner, 'article')
  await add('www', 'https://www.example.com/else', '', owner, 'article')
  expect((await get(POST_PAGE)).status).toBe(404)
  const manage = () => flat('/my/slides/talk', { Cookie: owner })
  expect(await manage()).not.toContain('リンクのページに並びます。')

  await seedCommunity(db, {
    id: 77,
    handle: 'example',
    name: 'Example',
    links: ['https://example.com/'],
  })
  const shown = await get(POST_PAGE)
  expect(shown.status).toBe(200)
  const body = (await shown.text()).replace(/\s+/g, ' ')
  expect(compactCardNames(body)).toEqual(['Owner talk'])
  expect(gatheringHead(body)).toMatchObject({
    whose: 'EExample',
    community: '/@example',
    ways: [{ text: 'リンク先を見る ↗' }],
  })
  // The row of the link names the community (F29-AC29).
  expect(await manage()).toContain('Example のページに並びます。')
  // A link in a community is a card to its page (F45-AC45).
  expect(await flat('/@owner/talk')).toContain(
    `<a class="related-link-card" href="${POST_PAGE}"`,
  )
  // `www.` is another host: its link is in no community (F30-AC65).
  expect((await get('/link/example.com/else')).status).toBe(404)
  expect(await flat('/@owner/www')).not.toContain(
    '<a class="related-link-page"',
  )

  // A draft's link on the host shows no page.
  await seedDeck(db, 'draft')
  await add('draft', 'https://example.com/draft', '', owner, 'article')
  expect((await get('/link/example.com/draft')).status).toBe(404)

  await orm.delete(communityLinks)
  expect((await get(POST_PAGE)).status).toBe(404)
})

test('F47-AC19: Given hosted and external talks, When readers open the author and matching link pages, Then public talks share the ordering and external cards use the author address', async () => {
  await seedPublic(db, 'hosted', 100, 'Hosted talk')
  await seedPublic(db, 'another', 50, 'Another talk', '2')
  const gathering = 'https://example.org/venue'
  for (const [slide, cookie] of [
    ['hosted', owner],
    ['another', bob],
  ] as const) {
    await add(slide, KANAGAWA, '', cookie)
    await add(slide, gathering, '', cookie)
  }
  await seedDeck(db, 'registered')
  await db
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(
      'registered',
      'https://www.slides.example/talk/',
      'https://slides.example/talk',
      'External talk',
      200,
    )
    .run()
  await add('registered', KANAGAWA)
  await add('registered', gathering)
  const canonical = 'href="/@owner/slides.example/talk"'
  for (const path of ['/@owner', KANAGAWA_PAGE, '/link/example.org/venue']) {
    const body = await flat(path)
    expect(body).toContain(canonical)
    expect(body.indexOf(canonical)).toBeLessThan(
      body.indexOf('href="/@owner/hosted"'),
    )
  }
  // On the top page it stands on the poster of its gathering (F44-AC37).
  expect(await flat('/')).toContain(canonical)
  await orm
    .insert(mutes)
    .values({ muter_user_id: '2', muted_user_id: OWNER_ID, created_at: 1 })
  expect(await flat(KANAGAWA_PAGE, { Cookie: bob })).not.toContain(canonical)
  expect(await flat('/link/example.org/venue', { Cookie: bob })).not.toContain(
    canonical,
  )
  expect(await flat('/@owner', { Cookie: bob })).toContain(canonical)
  await db
    .prepare('UPDATE external_slides SET published_at=NULL WHERE deck_id=?')
    .bind('registered')
    .run()
  for (const path of ['/', '/@owner', KANAGAWA_PAGE, '/link/example.org/venue'])
    expect(await flat(path)).not.toContain(canonical)
})

test.each(['draft', 'hidden', 'deleted', 'released'] as const)(
  'F47-AC19: Given a %s external slide, When its profile and its related event are opened, Then neither lists the private registration',
  async (state) => {
    await seedDeck(db, 'private-slide')
    await db
      .prepare(
        'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at, released_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .bind(
        'private-slide',
        'https://slides.example/private',
        'https://slides.example/private',
        'Private registration',
        state === 'draft' ? null : 10,
        state === 'released' ? 20 : null,
      )
      .run()
    await add('private-slide', KANAGAWA)
    if (state === 'hidden')
      await orm
        .update(decks)
        .set({ hidden_at: 20, hidden_by: 'operator', hidden_reason: 'test' })
        .where(eq(decks.id, 'private-slide'))
    if (state === 'deleted')
      await orm
        .update(decks)
        .set({ deleted_at: 20 })
        .where(eq(decks.id, 'private-slide'))
    expect(await flat('/@owner')).not.toContain(
      'href="/@owner/slides.example/private"',
    )
    expect((await get(KANAGAWA_PAGE)).status).toBe(404)
  },
)
