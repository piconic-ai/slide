import { drizzle } from 'drizzle-orm/d1'
import { eq, inArray, like } from 'drizzle-orm'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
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
  mutes,
  relatedLinkEvents,
  relatedLinks,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { addEventAliases } from '../feeds/alias-store'
import {
  OWNER_ID,
  resetTables,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { listPosters } from './home-gatherings-store'
import type { GatheringAfter, Posters } from './home-posters'
import type { LinkKind } from '../links/link'
import { normalizedUrlOf } from '../links/normalize'
import { coloursOf } from '../decks/slide-colours'
import { counting } from '../cost/test-counting'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = testEnv(platform.env)
const BOB = '2'
const CAROL = '3'
const DAVE = '4'
const GROUP = 61
let alice = ''

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await resetCommunities(db)
  alice = await signIn(env)
  await orm.insert(accounts).values([
    { user_id: BOB, handle: 'bob', created_at: 10 },
    { user_id: CAROL, handle: 'carol', created_at: 20 },
  ])
  await seedCommunity(db, {
    id: GROUP,
    handle: 'organizers',
    links: ['https://meet.example/', 'https://organizers.connpass.com/'],
    now: 1,
  })
})
afterAll(() => platform.dispose())

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
    env,
  )

const seedDave = () =>
  orm.insert(accounts).values({ user_id: DAVE, handle: 'dave', created_at: 30 })

/** The cards of the page of a gathering, as they stand on it. */
async function cardsOn(path: string, cookie = '') {
  const document = parseDocument(await (await open(path, cookie)).text())
  return DomUtils.findAll(
    ({ attribs }) => /(^| )card-cover( |$)/.test(attribs.class ?? ''),
    document.children,
  ).map(({ attribs }) => ({ href: attribs.href, title: attribs['aria-label'] }))
}

type More = Readonly<{ html: string; next: GatheringAfter | null }>
/** The names of the posters in what the service sends to be added. */
const namesIn = (html: string) =>
  DomUtils.findAll(
    ({ attribs }) => attribs.class === 'poster-name',
    parseDocument(html).children,
  ).map((name) => DomUtils.textContent(name))
const slidesIn = (html: string) =>
  DomUtils.findAll(
    ({ attribs }) => attribs.class === 'slide',
    parseDocument(html).children,
  ).map(({ attribs }) => attribs['aria-label'])

const all = { limit: 100, after: null }
const slidesOf = ({ posters }: Posters) =>
  posters.map(({ slides }) => slides.map(({ title }) => title))

/** One public slide of an author, linked to a meeting. */
async function talk(
  slug: string,
  at: number,
  meeting: string,
  owner = BOB,
  kind: LinkKind = 'event',
) {
  await seedPublic(db, slug, at, slug, owner)
  await seedTalkLink(db, {
    deckId: slug,
    owner,
    url: meeting,
    title: meeting,
    kind,
  })
}
/** A slide a community listed at a meeting of its own. */
async function listed(
  url: string,
  meetingUrl: string,
  linkedDeckId?: string,
  now = 80,
) {
  const added = await addExternalTalk(db, {
    communityId: GROUP,
    addedBy: OWNER_ID,
    now,
    meetingUrl,
    url,
    title: 'Listed ' + url,
    linkedDeckId,
    presenter: '',
    playerUrl: null,
  })
  expect(added.kind).toBe('added')
}

test.each([
  ['an address', 'https://meet.example/tokyo', 'other'],
  ['an event', 'https://organizers.connpass.com/event/923/', 'event'],
] as const)(
  'F44-AC37: Given %s with slides here, one also listed by a community, one registered by its author and one from another site, When its poster is read, Then it holds the very slides of its page, in their order, and leads there',
  async (_name, meeting, kind) => {
    await talk('older', 110, meeting, BOB, kind)
    await talk('newer', 130, meeting, CAROL, kind)
    // Listed first: a slide that is linked already is not listed again.
    await seedPublic(db, 'listed-too', 120, 'listed-too', BOB)
    await listed(TEST_ORIGIN + '/@bob/listed-too', meeting, 'listed-too')
    const linked = { owner: BOB, url: meeting, kind }
    await seedTalkLink(db, { deckId: 'listed-too', ...linked })
    await seedPublic(db, 'only-listed', 125, 'only-listed', CAROL)
    await listed(TEST_ORIGIN + '/@carol/only-listed', meeting, 'only-listed')
    await seedDeck(db, 'registered', BOB)
    await orm.insert(externalSlides).values({
      deck_id: 'registered',
      source_url: 'https://slides.example/keynote',
      normalized_url: 'https://slides.example/keynote',
      title: 'Registered',
      published_at: 115,
    })
    await seedTalkLink(db, { deckId: 'registered', ...linked })
    await listed('https://slides.example/other', meeting)
    // Two authors gave the same name to slides of the same second.
    for (const owner of [CAROL, BOB]) {
      await talk(`same-${owner}`, 100, meeting, owner, kind)
      await orm
        .update(decks)
        .set({ slug: 'same' })
        .where(eq(decks.id, `same-${owner}`))
    }
    // Neither a draft nor a hidden slide stands on the page.
    await talk('draft', 140, meeting, BOB, kind)
    await orm
      .update(decks)
      .set({ public_deployment_id: null })
      .where(eq(decks.id, 'draft'))
    await talk('hidden', 150, meeting, BOB, kind)
    await orm
      .update(decks)
      .set({ hidden_at: 200, hidden_reason: 'abuse' })
      .where(eq(decks.id, 'hidden'))

    const { posters, next } = await listPosters(db, null, all)

    expect(next).toBeNull()
    expect(posters).toHaveLength(1)
    const poster = posters[0]!
    expect(poster.title).toBe(meeting)
    expect(poster.slides.map(({ title }) => title)).toEqual([
      'newer',
      'only-listed',
      'listed-too',
      'Registered',
      'older',
      'same-2',
      'same-3',
      'Listed https://slides.example/other',
    ])
    expect(poster.slides.map(({ cover }) => cover?.kind)).toEqual([
      'deployment',
      'deployment',
      'deployment',
      undefined,
      'deployment',
      'deployment',
      'deployment',
      'external-talk',
    ])
    expect(await cardsOn(poster.href)).toEqual(
      poster.slides.map(({ href, title }) => ({ href, title })),
    )
    for (const { href } of poster.slides)
      expect((await open(href)).status, href).toBe(200)
  },
)

test('F52-AC3, F52-AC4: Given a slide on another site that its author registered and a community listed at a second gathering, When the posters are read, Then it has the same colours on both, and a slide here those of its own', async () => {
  const address = 'https://slides.example/keynote'
  await talk('here', 200, 'https://meet.example/first')
  await seedDeck(db, 'registered', CAROL)
  await orm.insert(externalSlides).values({
    deck_id: 'registered',
    source_url: address + '/',
    normalized_url: normalizedUrlOf(address + '/'),
    title: 'Registered',
    published_at: 210,
  })
  await seedTalkLink(db, {
    deckId: 'registered',
    owner: CAROL,
    url: 'https://meet.example/first',
    kind: 'event',
  })
  await talk('there', 100, 'https://meet.example/second')
  await listed(address, 'https://meet.example/second')

  const { posters } = await listPosters(db, null, all)

  expect(
    posters.map(({ slides }) => slides.map(({ colours }) => colours)),
  ).toEqual([
    [coloursOf(normalizedUrlOf(address)), coloursOf('here')],
    [coloursOf(normalizedUrlOf(address)), coloursOf('there')],
  ])
})

test('F52-AC2, F52-AC4: Given slides here and on another site whose authors chose colours, When the posters are read, Then both have them', async () => {
  const at = 'https://meet.example/chosen'
  await talk('here', 200, at)
  await seedDeck(db, 'registered', CAROL)
  await orm.insert(externalSlides).values({
    deck_id: 'registered',
    source_url: 'https://slides.example/chosen',
    normalized_url: 'https://slides.example/chosen',
    title: 'Registered',
    published_at: 100,
  })
  await seedTalkLink(db, {
    deckId: 'registered',
    owner: CAROL,
    url: at,
    kind: 'event',
  })
  const coloursNow = async () =>
    (await listPosters(db, null, all)).posters[0]!.slides.map(
      ({ colours }) => colours,
    )
  expect(await coloursNow()).toEqual([
    coloursOf('here'),
    coloursOf('https://slides.example/chosen'),
  ])

  for (const [id, colours] of [
    ['here', 'black-sesame'],
    ['registered', 'cream-soda'],
  ] as const)
    await orm.update(decks).set({ colours }).where(eq(decks.id, id))
  expect(await coloursNow()).toEqual(['black-sesame', 'cream-soda'])
})

test('F44-AC38, F44-AC50: Given gatherings of one, two and three slides, When a reader mutes or blocks an author, Then the posters are those that still have two to see', async () => {
  await talk('one', 100, 'https://meet.example/one')
  await talk('two-a', 210, 'https://meet.example/two')
  await listed('https://slides.example/two-b', 'https://meet.example/two')
  await talk('three-a', 310, 'https://meet.example/three')
  await talk('three-b', 320, 'https://meet.example/three', CAROL)
  await talk('three-c', 330, 'https://meet.example/three', CAROL)
  const forAlice = async () => slidesOf(await listPosters(db, OWNER_ID, all))
  const everything = [
    ['three-c', 'three-b', 'three-a'],
    ['two-a', 'Listed https://slides.example/two-b'],
  ]
  expect(slidesOf(await listPosters(db, null, all))).toEqual(everything)
  expect(await forAlice()).toEqual(everything)

  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 5 })
  expect(await forAlice()).toEqual([['three-c', 'three-b']])
  await orm.insert(blocks).values({
    blocker_user_id: OWNER_ID,
    blocked_user_id: CAROL,
    created_at: 5,
  })
  expect(await forAlice()).toEqual([])
  expect(slidesOf(await listPosters(db, null, all))).toEqual(everything)
})

test('F44-AC33: Given an address two authors share, an event and an address of one author, When a later slide joins the event, Then each stands since its page was there, and the last has none', async () => {
  const shared = 'https://docs.example/book'
  const event = 'https://meet.example/tokyo'
  await talk('early', 110, shared, BOB, 'other')
  await talk('same-author', 140, shared, BOB, 'other')
  await talk('second-author', 220, shared, CAROL, 'other')
  await talk('older-event', 180, event)
  await talk('latest', 390, event, CAROL, 'other')
  await talk('lonely', 500, 'https://docs.example/only', BOB, 'other')
  await talk('lonely-too', 510, 'https://docs.example/only', BOB, 'other')

  const { posters } = await listPosters(db, null, all)
  expect(
    posters.map(({ href, slides }) => [href, slides.map(({ title }) => title)]),
  ).toEqual([
    ['/link/docs.example/book', ['second-author', 'same-author', 'early']],
    ['/link/meet.example/tokyo', ['latest', 'older-event']],
  ])
})

test('F44-AC33: Given an untied address of an event and one that Luma knows by another name, When the posters are read, Then each leads to a page that is there', async () => {
  const connpass = 'https://connpass.com/event/33'
  const luma = 'https://luma.com/event/evt-ABC'
  for (const [name, url] of [
    ['legacy', connpass],
    ['luma', luma],
  ] as const)
    for (const owner of [BOB, CAROL]) await talk(name + owner, 200, url, owner)
  const legacy = await orm
    .select({ id: relatedLinks.id })
    .from(relatedLinks)
    .where(like(relatedLinks.deck_id, 'legacy%'))
  await orm.delete(relatedLinkEvents).where(
    inArray(
      relatedLinkEvents.link_id,
      legacy.map(({ id }) => id),
    ),
  )
  await addEventAliases(
    db,
    [{ aliasKey: luma, eventKey: 'https://luma.com/winter' }],
    300,
  )
  const paths = (await listPosters(db, null, all)).posters.map(
    ({ href }) => href,
  )
  expect(paths).toEqual([
    '/link/connpass.com/event/33',
    '/link/luma.com/winter',
  ])
  for (const path of paths) expect((await open(path)).status).toBe(200)
})

test('F44-AC33, F44-AC50: Given an event of Luma and slides that carry its id as an ordinary address, When a reader mutes the author of the event’s own link, Then the two others are still a poster', async () => {
  const aliasKey = 'https://luma.com/event/evt-abc'
  await seedDave()
  await talk('talk', 110, aliasKey)
  for (const [slug, owner] of [
    ['another', CAROL],
    ['third', DAVE],
  ] as const)
    await talk(slug, 120, 'https://www.luma.com/event/evt-abc', owner, 'other')
  await addEventAliases(
    db,
    [{ aliasKey, eventKey: 'https://luma.com/winter' }],
    300,
  )
  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 5 })

  const { posters } = await listPosters(db, OWNER_ID, all)
  expect(
    posters.map(({ href, slides }) => [href, slides.map(({ title }) => title)]),
  ).toEqual([['/link/luma.com/winter', ['another', 'third']]])
})

test('F44-AC33, F44-AC37: Given an event with two slides of other sites and one here, When the one here is withdrawn, Then the two are still its poster, and lead to its page', async () => {
  const meeting = 'https://meet.example/conf/'
  await talk('hosted', 110, meeting)
  for (const [n, now] of [
    ['one', 200],
    ['two', 210],
  ] as const)
    await listed(`https://slides.example/${n}`, meeting, undefined, now)
  await orm
    .update(decks)
    .set({ public_deployment_id: null })
    .where(eq(decks.id, 'hosted'))

  const { posters } = await listPosters(db, null, all)
  expect(slidesOf({ posters, next: null })).toEqual([
    ['Listed https://slides.example/one', 'Listed https://slides.example/two'],
  ])
  const { status } = await open(posters[0]!.href)
  expect(status).toBe(200)
})

test('F44-AC33: Given a listing whose address cannot be read, When its gathering has others, Then the earliest that can be read sets its place, though only one is asked for', async () => {
  const first = 'https://meet.example/first'
  const second = 'https://meet.example/second'
  await talk('hosted', 300, first)
  for (const [meeting, now] of [
    [first, 100],
    [second, 200],
    [second, 210],
    [first, 400],
  ] as const)
    await listed(`https://slides.example/${now}`, meeting, undefined, now)
  const paths = async (limit: number) =>
    (await listPosters(db, null, { limit, after: null })).posters.map(
      ({ href }) => href,
    )
  expect(await paths(5)).toEqual([
    '/link/meet.example/second',
    '/link/meet.example/first',
  ])
  expect(await paths(1)).toEqual(['/link/meet.example/second'])
  await orm
    .update(externalTalks)
    .set({ url: 'bad URL' })
    .where(eq(externalTalks.created_at, 100))
  expect(await paths(5)).toEqual([
    '/link/meet.example/first',
    '/link/meet.example/second',
  ])
  expect(await paths(1)).toEqual(['/link/meet.example/first'])
})

test('F44-AC39: Given gatherings, some made in the same second and some of one slide, When they are read a few at a time, Then each poster comes once, the newest first, and one that appears in between neither repeats nor hides one', async () => {
  const meeting = (n: number | string) => `https://meet.example/${n}`
  for (const [n, at] of [100, 200, 200, 200, 300, 400, 500].entries()) {
    await talk(`first-${n}`, at, meeting(n))
    if (n !== 4) await talk(`second-${n}`, at + 50, meeting(n), CAROL)
  }
  const whole = (await listPosters(db, null, all)).posters.map(
    ({ href }) => href,
  )
  expect(whole).toEqual(
    [6, 5, 1, 2, 3, 0].map((n) => `/link/meet.example/${n}`),
  )

  const read: string[] = []
  let after: GatheringAfter | null = null
  for (let turn = 0; turn < 4; turn += 1) {
    const page: Posters = await listPosters(db, null, { limit: 2, after })
    read.push(...page.posters.map(({ href }) => href))
    after = page.next
    if (turn === 0) {
      await talk('late-a', 900, meeting('late'))
      await talk('late-b', 901, meeting('late'), CAROL)
    }
    if (!after) break
  }
  expect(after).toBeNull()
  expect(read).toEqual(whole)
})

test('F44-AC39: Given an event and an address that leads to its page, When the posters are read at once and one by one, Then the page stands once, where it was first ready', async () => {
  const spring = 'https://luma.com/spring'
  await talk('event-a', 150, spring)
  await talk('event-b', 160, spring, CAROL)
  await talk('between-a', 300, 'https://meet.example/between')
  await talk('between-b', 310, 'https://meet.example/between', CAROL)
  for (const owner of [BOB, CAROL])
    await talk(
      `other-${owner}`,
      400,
      'https://www.luma.com/spring?group=local',
      owner,
      'other',
    )
  const expected = ['/link/meet.example/between', '/link/luma.com/spring']

  const whole = await listPosters(db, null, all)
  expect(whole.posters.map(({ href }) => href)).toEqual(expected)
  const first = await listPosters(db, null, { limit: 1, after: null })
  const second = await listPosters(db, null, { limit: 1, after: first.next })
  expect([first, second].flatMap(({ posters }) => posters)).toEqual(
    whole.posters,
  )
  expect(second.next).toBeNull()
})

test.each([
  ['event', '/link/meet.example'],
  ['other', '/link/meet.example/'],
] as const)(
  'F44-AC38: Given slides linked as %s to the top of a site, When the posters are read, Then they are a poster, as they are a page',
  async (kind, page) => {
    await talk('root-a', 100, 'https://meet.example/', BOB, kind)
    await talk('root-b', 110, 'https://meet.example/', CAROL, kind)

    const { posters } = await listPosters(db, null, all)

    expect(posters.map(({ href }) => href)).toEqual([page])
    expect(await cardsOn(page)).toEqual(
      posters[0]!.slides.map(({ href, title }) => ({ href, title })),
    )
  },
)

test('F44-AC38, F44-AC50: Given a page that is there for a slide its community listed, When a reader mutes the author of that slide, Then the two others are still a poster, as they are still on the page', async () => {
  const meeting = 'https://www.meet.example/quiet'
  await seedPublic(db, 'listed-one', 200, 'listed-one', CAROL)
  await listed(
    TEST_ORIGIN + '/@carol/listed-one',
    'https://meet.example/quiet',
    'listed-one',
  )
  await talk('mine-a', 210, meeting, BOB, 'other')
  await talk('mine-b', 220, meeting, BOB, 'other')
  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: CAROL, created_at: 5 })

  const { posters } = await listPosters(db, OWNER_ID, all)

  expect(posters.map(({ slides }) => slides.map(({ title }) => title))).toEqual(
    [['mine-b', 'mine-a']],
  )
  expect(await cardsOn(posters[0]!.href, alice)).toEqual(
    posters[0]!.slides.map(({ href, title }) => ({ href, title })),
  )
})

test('F44-AC39: Given many gatherings, When the last of them are asked for, Then those that already stand are not read again', async () => {
  for (let n = 0; n < 24; n += 1) {
    const meeting = `https://meet.example/${n}`
    await talk(`a-${n}`, 200 + n, meeting)
    await listed(`https://slides.example/${n}`, meeting, undefined, 200 + n)
  }
  const { env: counted, log } = counting(env)
  const read = async (after: GatheringAfter | null) => {
    const before = log.length
    const page = await listPosters(counted.DB, null, { limit: 4, after })
    return { page, statements: log.length - before }
  }
  const first = await read(null)
  let last = first
  while (last.page.next) last = await read(last.page.next)
  expect(last.page.posters.at(-1)?.title).toBe('https://meet.example/0')
  expect(last.statements).toBeLessThanOrEqual(first.statements)
})

test('F44-AC39, F44-AC50: Given more gatherings than the top page shows, When the next are asked for, Then up to ten come with where the rest begin, for this reader alone when they are signed in', async () => {
  for (let n = 0; n < 12; n += 1) {
    const meeting = `https://meet.example/${n}`
    await talk(`a-${n}`, 100 + n, meeting)
    await talk(`b-${n}`, 100 + n, meeting, n ? BOB : CAROL)
  }
  const first = await listPosters(db, null, { limit: 1, after: null })
  const more = (after: GatheringAfter, cookie = '') =>
    open(
      '/api/home/posters?' +
        new URLSearchParams({ at: String(after.at), key: after.key }),
      cookie,
    )
  const response = await more(first.next!)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
  const page = (await response.json()) as More
  expect(namesIn(page.html)).toEqual(
    Array.from({ length: 10 }, (_, n) => `https://meet.example/${10 - n}`),
  )
  expect(page.next).not.toBeNull()

  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 5 })
  const mine = await more(first.next!, alice)
  expect(mine.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await mine.json()).toEqual({ html: '', next: null })
})

test.each([
  '',
  '?at=1',
  '?key=https://meet.example/1',
  '?at=x&key=https://meet.example/1',
  '?at=1&key=',
  '?at=1&key=' + 'k'.repeat(8193),
])(
  'Given %j, which names no place among the posters, When the next are asked for, Then the request is refused',
  async (query) => {
    expect((await open('/api/home/posters' + query)).status).toBe(400)
  },
)

test('F44-AC39, F44-AC50: Given a reader whose account is suspended, When they ask for more posters, Then they come as on the top page, without the authors they muted', async () => {
  for (const [slug, owner] of [
    ['one', BOB],
    ['two', CAROL],
    ['three', CAROL],
  ] as const)
    await talk(slug, 100, 'https://meet.example/open', owner)
  await orm
    .insert(mutes)
    .values({ muter_user_id: OWNER_ID, muted_user_id: BOB, created_at: 1 })
  await orm.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'spam',
    suspended_at: 300,
    suspended_by: 'op@example.com',
  })

  const response = await open('/api/home/posters?at=9999&key=-', alice)

  expect(response.status).toBe(200)
  expect(slidesIn(((await response.json()) as More).html)).toEqual([
    'three',
    'two',
  ])
})

test('Given a listing whose stored address cannot be read, When posters are read, Then it does not make up the two slides', async () => {
  await talk('one', 100, 'https://meet.example/one')
  await listed('https://slides.example/a', 'https://meet.example/one')
  await orm.update(externalTalks).set({ url: 'bad URL' })
  expect(slidesOf(await listPosters(db, null, all))).toEqual([])
})
