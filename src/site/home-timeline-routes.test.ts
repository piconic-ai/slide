import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import { DomUtils, parseDocument } from 'htmlparser2'
import { counting } from '../cost/test-counting'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { followCommunity, unfollowCommunity } from '../communities/follow-store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import {
  accounts,
  blocks,
  decks,
  externalSlides,
  externalTalks,
  follows,
  mutes,
  relatedLinks,
  relatedLinkEvents,
  profilePictures,
  profiles,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { addEventAliases } from '../feeds/alias-store'
import { follow } from '../follows/store'
import { noticeCache } from '../maintenance/notice-middleware'
import {
  OWNER_ID,
  resetTables,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { listNewGatherings } from './home-gatherings-store'
import type { FollowingDeck, HomeDiscover } from './home-discover'
import { deckMoreQuery, type DeckAfter } from './home-more'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const BOB = '2'
const CAROL = '3'
const DAVE = '4'
const KANAGAWA = 61
const OSAKA = 62
let alice = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await resetCommunities(db)
  alice = await signIn(env)
  await orm.insert(accounts).values([
    { user_id: BOB, handle: 'bob', created_at: 10 },
    { user_id: CAROL, handle: 'carol', created_at: 20 },
    { user_id: DAVE, handle: 'dave', created_at: 30 },
  ])
})
afterAll(() => platform.dispose())

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )

const json = async <T>(path: string, cookie = ''): Promise<T> => {
  const response = await open(path, cookie)
  expect(response.status, path).toBe(200)
  return (await response.json()) as T
}

const following = (query = '', cookie = alice) =>
  json<FollowingDeck[] | null>(`/api/home/following-slides${query}`, cookie)

const hrefs = (cards: readonly { href: string }[] | null) =>
  (cards ?? []).map((card) => card.href)

const afterOf = (deck: FollowingDeck): DeckAfter => ({
  at: Date.parse(deck.publishedAt) / 1000,
  handle: deck.handle,
  slug: deck.slug,
})

/** Alice follows the community; the community a talk is in is by its link. */
const followKanagawa = async (id = KANAGAWA, handle = 'kanagawapm') => {
  await seedCommunity(db, {
    id,
    handle,
    links: [`https://${handle}.connpass.com/`],
    creator: OWNER_ID,
    now: 5,
  })
  await unfollowCommunity(db, { userId: OWNER_ID, communityId: id })
  await followCommunity(db, { userId: OWNER_ID, communityId: id, now: 1 })
}

const talkIn = async (
  slug: string,
  at: number,
  owner: string,
  handle = 'kanagawapm',
) => {
  await seedPublic(db, slug, at, slug, owner)
  await seedTalkLink(db, {
    deckId: slug,
    owner,
    url: `https://${handle}.connpass.com/event/${at}/`,
  })
}

describe('timeline title translation', () => {
  const limits = {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 100,
    unitsPerMillionChars: 1,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    maxSentences: 10,
    maxSentenceChars: 12,
    maxTotalChars: 100,
  }

  async function read(
    path: string,
    language: string,
    enabled = true,
    signedIn = path.startsWith('/api/home/'),
  ) {
    noticeCache.forget()
    const counted = counting({
      ...env,
      TRANSLATION_LIMITS: enabled ? limits : {},
    })
    try {
      const headers = new Headers({ 'Accept-Language': language })
      if (signedIn) headers.set('Cookie', alice)
      const response = await server.fetch(
        new Request(TEST_ORIGIN + path, { headers }),
        counted.env,
      )
      expect(response.status).toBe(200)
      const body = await response.text()
      const lookups = counted.log.filter(({ sql }) =>
        sql.includes('translation_opt_outs'),
      )
      return {
        body,
        headers: response.headers,
        lookups,
        queries: counted.usage.d1Queries,
      }
    } finally {
      counted.restore()
    }
  }

  test('F50-AC151: Given English titles, an opted-out author and an external slide, When the home opens in Japanese, Then one lookup marks only the allowed original cover and preserves its label', async () => {
    await seedPublic(db, 'sky', 30, 'Sky & sea')
    await seedPublic(db, 'lake', 20, 'Lake', BOB)
    await setTranslationAllowed(db, BOB, false, 1)
    await seedDeck(db, 'external')
    await orm.insert(externalSlides).values({
      deck_id: 'external',
      source_url: 'https://example.org/slides',
      normalized_url: 'https://example.org/slides',
      title: 'External',
      published_at: 40,
    })
    const { body, lookups } = await read('/', 'ja')
    expect(lookups).toHaveLength(1)
    const cards = DomUtils.findAll(
      (el) => el.attribs.class === 'timeline-card-body',
      parseDocument(body).children,
    )
    expect(cards).toHaveLength(2)
    for (const [index, card] of cards.entries()) {
      const title = index === 0 ? 'Sky & sea' : 'Lake'
      const names = DomUtils.findAll(
        (el) => el.attribs.class === 'deck-cover-name',
        card.children,
      )
      expect(names.map((el) => DomUtils.textContent(el))).toEqual([title])
      const links = DomUtils.findAll(
        (el) => el.attribs.class === 'card-cover compact-slide slide',
        card.children,
      )
      expect(links.map((el) => el.attribs['aria-label'])).toEqual([title])
      const marks = Object.entries(card.attribs).filter(([name]) =>
        name.startsWith('data-translation-'),
      )
      expect(Object.fromEntries(marks)).toEqual(
        index === 0
          ? {
              'data-translation-handle': 'owner',
              'data-translation-slug': 'sky',
              'data-translation-hold': '',
            }
          : {},
      )
    }
    const english = await read('/', 'en')
    expect(english.lookups).toHaveLength(0)
    expect(english.body).not.toContain('data-translation-hold')
  })

  test('F50-AC152: Given mixed languages and permissions, When both timelines return JSON, Then grants are language independent and only the anonymous response is shared for 60 seconds', async () => {
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    await follow(db, { follower: OWNER_ID, followee: CAROL, now: 2 })
    await seedPublic(db, 'sky', 40, 'Sky', BOB)
    await seedPublic(db, 'lake', 30, '湖', BOB)
    await seedPublic(db, 'sea', 20, 'Sea', CAROL)
    await seedPublic(db, 'fallback', 10, null, BOB)
    await setTranslationAllowed(db, CAROL, false, 1)
    for (const [path, signedIn] of [
      ['/api/public/slides', false],
      ['/api/public/slides', true],
      ['/api/home/following-slides', true],
    ] as const) {
      const ja = await read(path, 'ja', true, signedIn)
      const en = await read(path, 'en', true, signedIn)
      expect(ja.lookups).toHaveLength(1)
      expect(en.lookups).toHaveLength(1)
      expect(en.body).toBe(ja.body)
      expect(JSON.parse(ja.body)).toMatchObject([
        { name: 'Sky', translationAllowed: true },
        { name: '湖', translationAllowed: true },
        { name: 'Sea', translationAllowed: false },
        { name: 'fallback', translationAllowed: false },
      ])
      expect(ja.headers.get('Cache-Control')).toBe(
        signedIn ? 'private, no-store' : 'public, max-age=60',
      )
      expect(ja.headers.get('Vary')).not.toContain('Accept-Language')
    }
  })

  test('F50-AC152: Given missing, blank and oversized titles, When JSON is requested, Then no permission lookup runs', async () => {
    await seedPublic(db, 'fallback', 30, null)
    await seedPublic(db, 'blank', 20, '   ')
    await seedPublic(db, 'long', 10, 'x'.repeat(13))
    const { body, lookups } = await read('/api/public/slides', 'ja')
    expect(lookups).toHaveLength(0)
    expect(JSON.parse(body)).toMatchObject([
      { name: 'fallback', translationAllowed: false },
      { name: '   ', translationAllowed: false },
      { name: 'x'.repeat(13), translationAllowed: false },
    ])
  })

  test('COST-AC10 F50-AC151 F50-AC152: Given multiple candidates, When translation is enabled, Then each response adds one query and disabled responses have no marks or lookups', async () => {
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    await seedPublic(db, 'sky', 20, 'Sky', BOB)
    await seedPublic(db, 'sea', 10, 'Sea', BOB)
    for (const path of [
      '/',
      '/api/public/slides',
      '/api/home/following-slides',
    ]) {
      const off = await read(path, 'ja', false)
      const on = await read(path, 'ja')
      expect(off.lookups).toHaveLength(0)
      expect(off.body).not.toMatch(/data-translation-|translationAllowed/)
      expect(on.lookups).toHaveLength(1)
      expect(on.queries, path).toBe(off.queries + 1)
    }
  })
})

describe('the "following" tab', () => {
  test('F44-AC5: Given Alice follows Bob and a community, When she asks, Then the slides of both come as one list, newest first, each with its source', async () => {
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    await followKanagawa()
    await seedPublic(db, 'bobs', 300, 'Bob’s', BOB)
    await talkIn('carols-talk', 200, CAROL)
    await seedPublic(db, 'strangers', 400, 'Stranger’s', DAVE)
    await orm.insert(profilePictures).values({ user_id: BOB, uploaded_at: 42 })
    const list = await following()
    expect(hrefs(list)).toEqual(['/@bob/bobs', '/@carol/carols-talk'])
    // Each card carries its own author's face, read in the same query.
    expect(list?.map((deck) => deck.authorAvatarUrl)).toEqual([
      `/avatars/${BOB}?v=u42`,
      `/avatars/${CAROL}?v=g`,
    ])
    expect(list?.map((deck) => deck.source)).toEqual([
      { kind: 'person' },
      {
        kind: 'community',
        name: 'kanagawapm',
        href: '/@kanagawapm',
        color: 'red',
      },
    ])
  })

  test('F44-AC5: Given a slide of a followed person that is also in two followed communities, When she asks, Then it comes once, under the community she followed first', async () => {
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    await followKanagawa()
    await followKanagawa(OSAKA, 'osakapm')
    // The later follow, though its id is the smaller one.
    await unfollowCommunity(db, { userId: OWNER_ID, communityId: OSAKA })
    await followCommunity(db, {
      userId: OWNER_ID,
      communityId: OSAKA,
      now: 9,
    })
    await seedPublic(db, 'both', 300, 'Both', BOB)
    for (const [index, handle] of ['kanagawapm', 'osakapm'].entries())
      await seedTalkLink(db, {
        deckId: 'both',
        owner: BOB,
        url: `https://${handle}.connpass.com/event/${7 + index}/`,
      })
    const list = await following()
    expect(hrefs(list)).toEqual(['/@bob/both'])
    // The author is followed too, and the community is what the card shows.
    expect(list?.[0]?.source).toMatchObject({
      kind: 'community',
      name: 'kanagawapm',
    })
  })

  test('F44-AC5: Given a follower of nobody, or of people without a public slide, When she asks, Then the list is empty, not missing', async () => {
    expect(await following()).toEqual([])
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    await seedDeck(db, 'draft', BOB)
    expect(await following()).toEqual([])
  })

  test('F44-AC6: Given followed people and a community, When some are muted, blocked, suspended or hidden, Then their slides are left out', async () => {
    for (const person of [BOB, CAROL, DAVE])
      await follow(db, { follower: OWNER_ID, followee: person, now: 1 })
    await followKanagawa()
    await seedPublic(db, 'bobs', 500, 'Bob’s', BOB)
    await seedPublic(db, 'carols', 400, 'Carol’s', CAROL)
    await seedPublic(db, 'daves', 300, 'Dave’s', DAVE)
    await talkIn('daves-talk', 200, DAVE)
    await seedPublic(db, 'hidden', 100, 'Hidden', CAROL)
    expect(hrefs(await following())).toEqual([
      '/@bob/bobs',
      '/@carol/carols',
      '/@dave/daves',
      '/@dave/daves-talk',
      '/@carol/hidden',
    ])
    // A mute beside a follow that stayed, a block, a suspension and a takedown.
    await orm
      .insert(mutes)
      .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 1 })
    await orm.insert(blocks).values({
      blocker_user_id: OWNER_ID,
      blocked_user_id: DAVE,
      created_at: 1,
    })
    await orm
      .update(decks)
      .set({ hidden_at: 1, hidden_reason: 'x', hidden_by: 'op' })
      .where(eq(decks.id, 'hidden'))
    expect(hrefs(await following())).toEqual(['/@carol/carols'])
    await orm.insert(suspensions).values({
      user_id: CAROL,
      reason: 'test',
      suspended_at: 1,
      suspended_by: 'operator',
    })
    expect(await following()).toEqual([])
  })

  test('F44-AC6: Given a talk of a blocked author in a followed community, When she asks, Then it is left out (as the followed communities’ list always did)', async () => {
    await followKanagawa()
    await talkIn('blocked-talk', 200, BOB)
    await talkIn('fine-talk', 100, CAROL)
    await orm.insert(blocks).values({
      blocker_user_id: OWNER_ID,
      blocked_user_id: BOB,
      created_at: 1,
    })
    expect(hrefs(await following())).toEqual(['/@carol/fine-talk'])
  })

  test('F44-AC13: Given five slides, two published in the same second, When they are read two at a time, Then each comes once in order, and one published in between neither repeats nor hides one', async () => {
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    await follow(db, { follower: OWNER_ID, followee: CAROL, now: 1 })
    await seedPublic(db, 'd1', 100, 'One', BOB)
    await seedPublic(db, 'd2', 200, 'Two', BOB)
    await seedPublic(db, 'd3', 200, 'Three', CAROL)
    await seedPublic(db, 'd4', 300, 'Four', BOB)
    await seedPublic(db, 'd5', 400, 'Five', CAROL)
    const first = (await following('?limit=2'))!
    expect(hrefs(first)).toEqual(['/@carol/d5', '/@bob/d4'])
    const second = (await following(deckMoreQuery(afterOf(first[1]!), 1)))!
    expect(hrefs(second)).toEqual(['/@bob/d2', '/@carol/d3'])
    await seedPublic(db, 'd6', 500, 'Six', BOB)
    const third = (await following(deckMoreQuery(afterOf(second[1]!), 1)))!
    expect(hrefs(third)).toEqual(['/@bob/d1'])
  })

  test('F44-AC12: Given no limit, When the list is read, Then it reads the twelve the timeline shows first', async () => {
    await follow(db, { follower: OWNER_ID, followee: BOB, now: 1 })
    for (let i = 0; i < 14; i++)
      await seedPublic(db, `d${i}`, 100 + i, null, BOB)
    expect(await following()).toHaveLength(12)
  }, 30000)

  test('F44-AC8: Given no session or a forged one, When the list is asked for, Then nothing is answered and no cache may keep it', async () => {
    for (const cookie of ['', '__Host-slide_owner=forged.value']) {
      const response = await open('/api/home/following-slides', cookie)
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('null')
      expect(response.headers.get('Cache-Control')).toContain(
        'private, no-store',
      )
      expect(response.headers.get('Vary')).toContain('Cookie')
    }
  })

  test.each([
    ['?limit=102'],
    ['?limit=0'],
    ['?at=1&handle=alice'],
    ['?at=x&handle=alice&slug=a'],
  ])('Given %s, When it is asked for, Then it answers 400', async (query) => {
    expect(
      (await open(`/api/home/following-slides${query}`, alice)).status,
    ).toBe(400)
  })
})

const discover = (cookie = '') =>
  json<HomeDiscover>('/api/home/discover', cookie)

describe('the carousels', () => {
  test('F44-AC17: Given people registered at different times, When Alice asks, Then the newest come first, whether or not they published, and not herself', async () => {
    await seedPublic(db, 'bobs', 100, 'Bob’s', BOB)
    const { people, signedIn } = await discover(alice)
    expect(signedIn).toBe(true)
    expect(people.map((person) => person.handle)).toEqual([
      'dave',
      'carol',
      'bob',
    ])
  })

  test('F44-AC17: Given people Alice muted, blocked, who blocked her, or who are suspended, followed or not, When she asks, Then none of them is listed', async () => {
    await orm
      .insert(mutes)
      .values({ muter_user_id: OWNER_ID, muted_user_id: CAROL, created_at: 1 })
    await orm.insert(blocks).values({
      blocker_user_id: DAVE,
      blocked_user_id: OWNER_ID,
      created_at: 1,
    })
    const EVE = '5'
    const FRANK = '6'
    await orm.insert(accounts).values([
      { user_id: EVE, handle: 'eve', created_at: 40 },
      { user_id: FRANK, handle: 'frank', created_at: 50 },
    ])
    await orm.insert(blocks).values({
      blocker_user_id: OWNER_ID,
      blocked_user_id: EVE,
      created_at: 1,
    })
    await orm.insert(suspensions).values({
      user_id: FRANK,
      reason: 'test',
      suspended_at: 1,
      suspended_by: 'operator',
    })
    // Bob is left, not followed. Follows made before the mute, the blocks
    // or the suspension stay stored; they do not bring anyone back.
    expect(
      (await discover(alice)).people.map((person) => person.handle),
    ).toEqual(['bob'])
    await orm.insert(follows).values(
      [CAROL, DAVE, EVE, FRANK].map((followee) => ({
        follower_user_id: OWNER_ID,
        followee_user_id: followee,
        created_at: 0,
      })),
    )
    expect(
      (await discover(alice)).people.map((person) => person.handle),
    ).toEqual(['bob'])
  })

  test('F44-AC17: Given Alice follows everyone, When she asks, Then they are all listed, newest first, as followed, and not herself', async () => {
    for (const followee of [BOB, CAROL, DAVE])
      await follow(db, { follower: OWNER_ID, followee, now: 1 })
    expect(
      (await discover(alice)).people.map((person) => [
        person.handle,
        person.following,
      ]),
    ).toEqual([
      ['dave', true],
      ['carol', true],
      ['bob', true],
    ])
  })

  test('F44-AC17: Given Alice follows Dave, When she asks, Then the people she does not follow come first and Dave after them', async () => {
    await follow(db, { follower: OWNER_ID, followee: DAVE, now: 1 })
    expect(
      (await discover(alice)).people.map((person) => [
        person.handle,
        person.following,
      ]),
    ).toEqual([
      ['carol', false],
      ['bob', false],
      ['dave', true],
    ])
  })

  test('F44-AC17: Given twelve people Alice does not follow and one she follows, When she asks, Then the twelve come and the followed one does not', async () => {
    await follow(db, { follower: OWNER_ID, followee: DAVE, now: 1 })
    await orm.insert(accounts).values(
      Array.from({ length: 10 }, (_, i) => ({
        user_id: `9${i}`,
        handle: `p${i}`,
        created_at: 100 + i,
      })),
    )
    const { people } = await discover(alice)
    expect(people).toHaveLength(12)
    expect(people.every((person) => !person.following)).toBe(true)
    expect(people.map((person) => person.handle)).not.toContain('dave')
  })

  test('F44-AC17: Given a visitor who is not signed in, When they ask, Then everybody but the suspended is listed, newest first, and the answer may be cached for a minute', async () => {
    await orm.insert(suspensions).values({
      user_id: CAROL,
      reason: 'test',
      suspended_at: 1,
      suspended_by: 'operator',
    })
    const response = await open('/api/home/discover')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(response.headers.get('Vary')).toContain('Cookie')
    const answer = (await response.json()) as HomeDiscover
    expect(answer.signedIn).toBe(false)
    expect(answer.people.map((person) => person.handle)).toEqual([
      'dave',
      'bob',
      'owner',
    ])
  })

  test('F44-AC19: Given a person who wrote a name, a bio, a place and a site, When the carousel reads them, Then only the name, the handle, the link and the picture come', async () => {
    await orm.insert(profiles).values({
      user_id: BOB,
      name: 'Bob <b>B.</b>',
      bio: 'bio-text',
      location: 'place-text',
      website: 'https://site.example',
      use_gravatar: 0,
    })
    const bob = (await discover(alice)).people.find(
      (person) => person.handle === 'bob',
    )
    expect(bob).toEqual({
      handle: 'bob',
      name: 'Bob <b>B.</b>',
      href: '/@bob',
      avatarUrl: expect.stringMatching(/^\/avatars\/2\?v=/),
      initial: 'B',
      followsYou: false,
      following: false,
    })
    expect(JSON.stringify(bob)).not.toMatch(/bio-text|place-text|site\.example/)
  })

  test('F44-AC32: Given Bob follows Alice and Carol does not, When Alice reads the carousel, Then only Bob’s card is marked as following her, and nothing else of it comes', async () => {
    await follow(db, { follower: BOB, followee: OWNER_ID, now: 5 })
    const { people } = await discover(alice)
    expect(people.map((person) => [person.handle, person.followsYou])).toEqual(
      expect.arrayContaining([
        ['bob', true],
        ['carol', false],
      ]),
    )
    expect((await discover('')).people.every((p) => !p.followsYou)).toBe(true)
  })

  test('F44-AC19: Given a person with no profile row, When the carousel reads them, Then their handle stands for the name', async () => {
    const carol = (await discover(alice)).people.find(
      (person) => person.handle === 'carol',
    )
    expect(carol).toMatchObject({ name: 'carol', initial: 'C' })
  })

  test('F44-AC18: Given communities made at different times and Alice follows one, When she asks, Then the newest come first without the one she follows', async () => {
    for (const [id, now] of [
      [61, 10],
      [62, 20],
      [63, 30],
    ] as const)
      await seedCommunity(db, {
        id,
        handle: `c${id}`,
        links: [`https://c${id}.connpass.com/`],
        creator: BOB,
        now,
      })
    await followCommunity(db, { userId: OWNER_ID, communityId: 62, now: 40 })
    expect(
      (await discover(alice)).communities.map((card) => card.handle),
    ).toEqual(['c63', 'c61'])
    // A visitor who is not signed in follows none.
    expect((await discover()).communities.map((card) => card.handle)).toEqual([
      'c63',
      'c62',
      'c61',
    ])
  })

  test('F44-AC20: Given a community with a description, When the carousel reads it, Then its logo, name, description and link come, and no count', async () => {
    await seedCommunity(db, {
      id: 70,
      handle: 'kanagawapm',
      name: 'Kanagawa.pm 🐪',
      links: ['https://kanagawapm.connpass.com/'],
      creator: BOB,
    })
    const [card] = (await discover()).communities
    expect(card).toMatchObject({
      handle: 'kanagawapm',
      name: 'Kanagawa.pm 🐪',
      href: '/@kanagawapm',
      logo: { kind: 'initial', letter: 'K' },
    })
    expect(Object.keys(card!).sort()).toEqual([
      'description',
      'handle',
      'href',
      'logo',
      'name',
    ])
  })

  test('F44-AC17: Given more people than a carousel holds, When it is asked for, Then twelve come', async () => {
    await orm.insert(accounts).values(
      Array.from({ length: 15 }, (_, i) => ({
        user_id: `9${i}`,
        handle: `p${i}`,
        created_at: 100 + i,
      })),
    )
    expect((await discover(alice)).people).toHaveLength(12)
  })

  test('F44-AC18: Given nobody and no community, When the carousels are asked for, Then both are empty lists, not missing', async () => {
    await resetTables(db)
    await resetCommunities(db)
    expect(await discover()).toEqual({
      signedIn: false,
      people: [],
      communities: [],
      gatherings: [],
    })
  })
})

describe('the gathering carousel', () => {
  test('F44-AC33: Given a shared link, an event, and a single-author link, When a later slide joins the shared link, Then only eligible pages appear in first-eligibility order', async () => {
    const shared = 'https://docs.example/book'
    const event = 'https://meet.example/tokyo'
    for (const [slug, at, owner, url, kind] of [
      ['early', 110, BOB, shared, 'other'],
      ['same-author', 140, BOB, shared, 'other'],
      ['second-author', 220, CAROL, shared, 'other'],
      ['older-event', 180, BOB, event, 'event'],
      ['latest', 390, DAVE, event, 'other'],
      ['lonely', 500, BOB, 'https://docs.example/only', 'other'],
    ] as const) {
      await seedPublic(db, slug, at, slug, owner)
      await seedTalkLink(db, {
        deckId: slug,
        owner,
        url,
        kind,
        title: url === event ? 'Tokyo' : 'Book',
      })
    }
    expect((await discover()).gatherings).toEqual([
      {
        href: '/link/docs.example/book',
        title: 'Book',
        slideCount: 3,
        communityName: null,
        sampleTitles: ['second-author', 'same-author'],
      },
      {
        href: '/link/meet.example/tokyo',
        title: 'Tokyo',
        slideCount: 2,
        communityName: null,
        sampleTitles: ['latest', 'older-event'],
      },
    ])
    await orm
      .insert(mutes)
      .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 5 })
    expect(
      (await discover(alice)).gatherings.map(
        ({ slideCount, sampleTitles }) => ({ slideCount, sampleTitles }),
      ),
    ).toEqual([
      { slideCount: 1, sampleTitles: ['second-author'] },
      { slideCount: 1, sampleTitles: ['latest'] },
    ])
  })

  test('F44-AC34: Given a gathering with external and hosted slides, When the reader opens its card, Then its title, community, combined count and visible examples agree with the page', async () => {
    await seedCommunity(db, {
      id: KANAGAWA,
      handle: 'organizers',
      name: 'Organizers',
      links: ['https://meet.example/'],
      now: 50,
    })
    const meetingUrl = 'https://meet.example/tokyo'
    const external = {
      communityId: KANAGAWA,
      meetingUrl,
      title: 'External slides',
      url: 'https://slides.example/one',
      presenter: 'Speaker',
      playerUrl: null,
      addedBy: OWNER_ID,
      now: 80,
    }
    expect((await addExternalTalk(db, external)).kind).toBe('added')
    const before = (await discover()).gatherings
    expect(before).toMatchObject([
      {
        communityName: 'Organizers',
        slideCount: 1,
        sampleTitles: ['External slides'],
      },
    ])
    await seedPublic(db, 'hosted', 110, 'Hosted slides', BOB)
    await seedTalkLink(db, {
      deckId: 'hosted',
      owner: BOB,
      url: meetingUrl,
      title: 'Tokyo',
    })
    const [card] = (await discover()).gatherings
    expect(card).toEqual({
      title: 'Tokyo',
      href: '/link/meet.example/tokyo',
      communityName: 'Organizers',
      slideCount: 2,
      sampleTitles: ['Hosted slides', 'External slides'],
    })
    expect(await (await open(card!.href)).text()).toContain('External slides')
    await orm.update(externalTalks).set({ hidden_at: 300 })
    await orm.insert(blocks).values({
      blocker_user_id: OWNER_ID,
      blocked_user_id: BOB,
      created_at: 5,
    })
    expect((await discover(alice)).gatherings).toEqual([])
    expect((await discover()).gatherings[0]?.sampleTitles).toEqual([
      'Hosted slides',
    ])
  })
})

test('F44-AC33: Given an untied event-shaped URL and a Luma alias, When the reader asks for gatherings, Then only readable canonical paths appear', async () => {
  const connpass = 'https://connpass.com/event/33'
  const luma = 'https://luma.com/event/evt-ABC'
  for (const [deckId, url] of [
    ['legacy', connpass],
    ['luma-id', luma],
  ] as const) {
    await seedPublic(db, deckId, 200, deckId, BOB)
    await seedTalkLink(db, { deckId, linkId: deckId, url, owner: BOB })
  }
  await orm
    .delete(relatedLinkEvents)
    .where(eq(relatedLinkEvents.link_id, 'legacy'))
  await addEventAliases(
    db,
    [{ aliasKey: luma, eventKey: 'https://luma.com/winter' }],
    300,
  )
  const paths = (await discover()).gatherings.map((card) => card.href)
  expect(paths).toEqual([
    '/link/connpass.com/event/33',
    '/link/luma.com/winter',
  ])
  for (const path of paths) expect((await open(path)).status).toBe(200)
  // Before event inference, an untied id could have remained under an alias which now redirects.
  await orm
    .delete(relatedLinkEvents)
    .where(eq(relatedLinkEvents.link_id, 'luma-id'))
  await orm
    .update(relatedLinks)
    .set({ gather_key: luma })
    .where(eq(relatedLinks.id, 'luma-id'))
  expect((await discover()).gatherings.map((card) => card.href)).toEqual([
    '/link/connpass.com/event/33',
  ])
})

test('F44-AC34: Given an external talk keeps a distinct written event public, When its last hosted slide is withdrawn, Then the card opens the surviving event', async () => {
  const url = 'https://www.group.example/conf/'
  const path = '/link/www.group.example/conf'
  await seedCommunity(db, {
    id: KANAGAWA,
    handle: 'organizers',
    links: ['https://www.group.example/'],
  })
  await seedPublic(db, 'hosted', 110, 'Hosted slides', BOB)
  await seedTalkLink(db, { deckId: 'hosted', owner: BOB, url })
  expect(
    (
      await addExternalTalk(db, {
        communityId: KANAGAWA,
        meetingUrl: url,
        title: 'External slides',
        url: 'https://slides.example/one',
        presenter: 'Speaker',
        playerUrl: null,
        addedBy: OWNER_ID,
        now: 200,
      })
    ).kind,
  ).toBe('added')
  await orm
    .update(decks)
    .set({ public_deployment_id: null })
    .where(eq(decks.id, 'hosted'))
  expect((await open(path)).status).toBe(200)
  const [card] = (await discover()).gatherings
  expect(card).toMatchObject({
    href: path,
    slideCount: 1,
    sampleTitles: ['External slides'],
  })
  expect(await (await open(card!.href)).text()).toContain('External slides')
})

test('F44-AC33: Given a named Luma event and a visible slide carrying its id as an ordinary link, When the reader mutes the event link author, Then the visible slide keeps the named gathering discoverable', async () => {
  const aliasKey = 'https://luma.com/event/evt-abc'
  const eventKey = 'https://luma.com/winter'
  await seedPublic(db, 'talk', 110, 'Bob slides', BOB)
  await seedTalkLink(db, { deckId: 'talk', owner: BOB, url: aliasKey })
  await seedPublic(db, 'another', 120, 'Carol slides', CAROL)
  await seedTalkLink(db, {
    deckId: 'another',
    owner: CAROL,
    url: 'https://www.luma.com/event/evt-abc',
    kind: 'other',
  })
  await addEventAliases(db, [{ aliasKey, eventKey }], 300)
  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 5 })
  const path = '/link/luma.com/winter'
  expect(await (await open(path, alice)).text()).toContain('Carol slides')
  expect((await discover(alice)).gatherings).toMatchObject([
    { href: path, slideCount: 1, sampleTitles: ['Carol slides'] },
  ])
})

test('F44-AC33: Given an unreadable first external talk, When a gathering has later public material, Then the earliest readable material sets its rank', async () => {
  await seedCommunity(db, {
    id: KANAGAWA,
    handle: 'organizers',
    links: ['https://group.example/'],
    now: 50,
  })
  const meeting = 'https://group.example/meeting'
  await seedPublic(db, 'hosted', 300, 'Hosted slides', BOB)
  await seedTalkLink(db, { deckId: 'hosted', url: meeting, owner: BOB })
  const external = {
    communityId: KANAGAWA,
    title: 'External slides',
    presenter: 'Speaker',
    playerUrl: null,
    addedBy: OWNER_ID,
  }
  for (const [meetingUrl, now] of [
    [meeting, 100],
    ['https://group.example/second', 200],
    [meeting, 400],
  ] as const)
    expect(
      (
        await addExternalTalk(db, {
          ...external,
          meetingUrl,
          now,
          url: 'https://slides.example/' + now,
        })
      ).kind,
    ).toBe('added')
  const paths = async () =>
    (await discover()).gatherings.map((card) => card.href)
  expect(await paths()).toEqual([
    '/link/group.example/second',
    '/link/group.example/meeting',
  ])
  // With one slot the provisional front runner must yield to the next batch.
  expect((await listNewGatherings(db, null, 1))[0]?.href).toBe(
    '/link/group.example/second',
  )
  await orm
    .update(externalTalks)
    .set({ url: 'bad URL' })
    .where(eq(externalTalks.created_at, 100))
  expect(await paths()).toEqual([
    '/link/group.example/meeting',
    '/link/group.example/second',
  ])
})

test.each(['mute', 'block'] as const)(
  'F44-AC33: Given a curated site deck, When a reader uses %s on its author, Then discovery omits the deck and its count',
  async (rule) => {
    const meetingUrl = 'https://organizers.connpass.com/event/923/'
    await seedCommunity(db, {
      id: KANAGAWA,
      handle: 'organizers',
      links: ['https://organizers.connpass.com/'],
    })
    await seedPublic(db, 'native-talk', 110, 'Native slides', BOB)
    for (const [url, title, linkedDeckId] of [
      [
        'https://slide.community/@bob/native-talk',
        'Native slides',
        'native-talk',
      ],
      ['https://slides.example/talk', 'External slides', undefined],
    ] as const) {
      expect(
        (
          await addExternalTalk(db, {
            communityId: KANAGAWA,
            meetingUrl,
            url,
            title,
            linkedDeckId,
            presenter: '',
            playerUrl: null,
            addedBy: OWNER_ID,
            now: 200,
          })
        ).kind,
      ).toBe('added')
    }
    expect((await discover(alice)).gatherings[0]).toMatchObject({
      slideCount: 2,
      sampleTitles: ['Native slides', 'External slides'],
    })
    if (rule === 'mute') {
      await orm.insert(mutes).values({
        muter_user_id: OWNER_ID,
        muted_user_id: BOB,
        created_at: 300,
      })
    } else {
      await orm.insert(blocks).values({
        blocker_user_id: OWNER_ID,
        blocked_user_id: BOB,
        created_at: 300,
      })
    }
    expect((await discover(alice)).gatherings[0]).toMatchObject({
      slideCount: 1,
      sampleTitles: ['External slides'],
    })
    await orm
      .delete(externalTalks)
      .where(eq(externalTalks.url, 'https://slides.example/talk'))
    expect((await discover(alice)).gatherings).toEqual([])
  },
)
