import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { gatherKeyOf } from '../links/gather'
import { linkTargetOf } from '../links/link-address'
import { normalizedUrlOf } from '../links/normalize'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { parseHttpsUrl } from '../share/https-url'
import { externalSlides, externalTalks, relatedLinks } from './schema'
import { applyMigrations } from './test-migrations'

const BEFORE = '0084_deck_metadata.sql'
const MIGRATION = '0085_document_query_free.sql'

const platforms: Awaited<ReturnType<typeof getPlatformProxy<Env>>>[] = []
afterAll(() => Promise.all(platforms.map((one) => one.dispose())))

/** A fresh local D1 with the migrations before this one applied. */
async function before() {
  const platform = await getPlatformProxy<Env>({ persist: false })
  platforms.push(platform)
  const database = platform.env.DB
  await applyMigrations(database, { until: BEFORE })
  // The links these tests add go through the current Worker, which writes
  // related_links.repo_url (migration 0089, after this one): give the older
  // schema the column the Worker needs.
  const orm = drizzle(database)
  await orm.run(sql`ALTER TABLE related_links ADD COLUMN repo_url TEXT`)
  // Its lists read decks.colours (migration 0097) and profiles.gravatar_found (0103).
  await orm.run(sql`ALTER TABLE decks ADD COLUMN colours TEXT`)
  await orm.run(sql`ALTER TABLE profiles ADD COLUMN gravatar_found INTEGER`)
  // Saving a community through the current Worker also reads and writes
  // community_repo_links (migration 0089), so the older schema gets the
  // columns the Worker uses.
  await orm.run(sql`CREATE TABLE community_repo_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    community_id INTEGER NOT NULL REFERENCES communities (id),
    url TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL
  )`)
  return { env: testEnv(platform.env), database, orm }
}

const RULED = /(^|\.)(speakerdeck|docswell)\.com\.?$/u

/**
 * The form the Worker before this migration gave: the same function with the
 * two sites ruled by the common rules alone, as a host of no rule is.
 */
function previously(form: (href: string) => string, href: string): string {
  const url = new URL(href)
  url.hostname = url.hostname.replace(RULED, '$1$2.invalid')
  return form(url.href).replace(
    /^(https:\/\/(?:[^/?:]*\.)?)(speakerdeck|docswell)\.invalid(?=[:/?]|$)/u,
    '$1$2.com',
  )
}

const keep = (typed: string) => {
  const parsed = parseHttpsUrl(typed, 2000)
  if (!parsed.ok) throw new Error(`not an address: ${typed}`)
  return parsed.url
}

// The documents of F27-AC91 and F27-AC92 with a query, the pages of the two
// sites that are no document, and other sites, each written several ways.
const HOSTS = [
  'speakerdeck.com',
  'www.speakerdeck.com',
  'SpeakerDeck.com.',
  'speakerdeck.com:8443',
  'www.www.speakerdeck.com',
  'docswell.com',
  'www.docswell.com',
  'docs.docswell.com',
  'example.com',
]
const PATHS = [
  '/kfly8/deck',
  '/kfly8/deck/',
  '/player/abc123',
  '/c/technology',
  '/kfly8',
  '/kfly8/deck/extra',
  '/s/kfly8/ZQ1X7P-talk',
  '/s/kfly8/ZQ1X7P-talk-two/',
  '/s/kfly8/ZQ1X7P',
  '/s/kfly8/-talk',
  '/s/kfly8/Z_Q-talk',
  '/s/kfly8/ZQ1X7P-talk/extra',
  '/slide/ZQ1X7P/embed',
  '/',
]
const QUERIES = [
  '',
  '?slide=2',
  '?ref=x',
  '?slide=2&ref=x&a',
  '?utm_source=x',
  '?b=2&a=1#p2',
  '?q="x"\\y',
]
const hrefs = [
  ...new Set(
    HOSTS.flatMap((host) =>
      PATHS.flatMap((path) =>
        QUERIES.map((query) => keep(`https://${host}${path}${query}`)),
      ),
    ),
  ),
]

test('F27-AC91, F27-AC92: Given related links, external slides and community talks kept before the rule, When the migration is applied, Then every stored form is the one normalizedUrlOf and gatherKeyOf give now', async () => {
  const { database, orm } = await before()
  await seedDeck(database, 'talk')
  await seedCommunity(database, {
    id: 1,
    handle: 'organizers',
    links: ['https://meet.example/'],
  })
  // One registration and one talk of each document, as their unique
  // indexes allow.
  const claimed = new Set(
    new Map(hrefs.map((url) => [normalizedUrlOf(url), url])).values(),
  )
  // As the Worker before the migration writes them: with its forms. One
  // batch keeps the thousand-odd rows to a single round trip (#1068).
  const statement = (query: string, ...values: unknown[]) =>
    database.prepare(query).bind(...values)
  await database.batch(
    [...hrefs.entries()].flatMap(([at, url]) => {
      const normalized = previously(normalizedUrlOf, url)
      const key = previously(gatherKeyOf, url)
      const link = statement(
        `INSERT INTO related_links (id, deck_id, kind, url, normalized_url, gather_key, link_host, title, position, created_at) VALUES (?, 'talk', 'other', ?, ?, ?, 'x', NULL, ?, 1)`,
        `l${at}`,
        url,
        normalized,
        key,
        at + 1,
      )
      if (!claimed.has(url)) return [link]
      return [
        link,
        statement(
          `INSERT INTO decks (id, slug, owner_user_id, created_at) VALUES (?, ?, ?, 1)`,
          `d${at}`,
          `d${at}`,
          OWNER_ID,
        ),
        statement(
          `INSERT INTO external_slides (deck_id, source_url, normalized_url, title) VALUES (?, ?, ?, 't')`,
          `d${at}`,
          url,
          normalized,
        ),
        // The talk's meeting is the address too, so its key is rebuilt as well.
        statement(
          `INSERT INTO external_talks (id, community_id, gather_key, meeting_url, url, normalized_url, title, presenter, added_by, created_at) VALUES (?, 1, ?, ?, ?, ?, 't', 'p', '722500', 1)`,
          at + 1,
          key,
          url,
          url,
          normalized,
        ),
      ]
    }),
  )
  const changed = hrefs.filter(
    (url) => previously(normalizedUrlOf, url) !== normalizedUrlOf(url),
  )
  // The rule changes some of them, and the others stay as they were.
  expect(changed.length).toBeGreaterThan(20)
  expect(changed.length).toBeLessThan(hrefs.length / 2)

  await applyMigrations(database, { after: BEFORE, until: MIGRATION })

  const links = await orm
    .select({
      url: relatedLinks.url,
      normalized: relatedLinks.normalized_url,
      key: relatedLinks.gather_key,
    })
    .from(relatedLinks)
    .orderBy(relatedLinks.position)
  expect(links).toEqual(
    hrefs.map((url) => ({
      url,
      normalized: normalizedUrlOf(url),
      key: gatherKeyOf(url),
    })),
  )
  const slides = await orm
    .select({
      url: externalSlides.source_url,
      normalized: externalSlides.normalized_url,
    })
    .from(externalSlides)
  expect(new Map(slides.map((row) => [row.url, row.normalized]))).toEqual(
    new Map([...claimed].map((url) => [url, normalizedUrlOf(url)])),
  )
  const talks = await orm
    .select({
      url: externalTalks.url,
      normalized: externalTalks.normalized_url,
      key: externalTalks.gather_key,
    })
    .from(externalTalks)
    .orderBy(externalTalks.id)
  expect(talks).toEqual(
    hrefs
      .filter((url) => claimed.has(url))
      .map((url) => ({
        url,
        normalized: normalizedUrlOf(url),
        key: linkTargetOf(url).gatherKey,
      })),
  )
})

const DECK = 'https://speakerdeck.com/kfly8/deck'

/** Opens a page of the service as an anonymous reader. */
const open = (env: Env, path: string) =>
  server.fetch(new Request(TEST_ORIGIN + path), env)

test("F27-AC91: Given two authors' links to one deck kept with other queries before the rule, When the migration is applied, Then the deck's link page gathers both slides", async () => {
  const { env, database, orm } = await before()
  await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  for (const [slide, url, owner] of [
    ['first', `${DECK}?slide=3`, OWNER_ID],
    ['second', `${DECK}?ref=x`, INVITED_ID],
  ] as const) {
    await seedPublic(database, slide, 5, `Slide ${slide}`, owner)
    await seedTalkLink(database, { deckId: slide, url, kind: 'other', owner })
  }
  // As the Worker before the migration wrote them: each with its query.
  await orm.run(
    sql`UPDATE related_links SET normalized_url = url, gather_key = url`,
  )
  // Under the forms kept so far, the two links gather apart.
  expect((await open(env, '/link/speakerdeck.com/kfly8/deck')).status).toBe(404)

  await applyMigrations(database, { after: BEFORE, until: MIGRATION })

  const gathered = await open(env, '/link/speakerdeck.com/kfly8/deck')
  expect(gathered.status).toBe(200)
  const html = await gathered.text()
  expect(html).toContain('Slide first')
  expect(html).toContain('Slide second')
})

test('F47-AC20, F47-AC43: Given a community talk and an author slide of one deck kept with other queries before the rule, When the migration is applied, Then the author slide replaces the community talk', async () => {
  const { env, database, orm } = await before()
  const meeting = 'https://meet.example/show'
  await signIn(env, 'alice')
  await seedCommunity(database, {
    id: 1,
    handle: 'organizers',
    links: ['https://meet.example/'],
  })
  expect(
    await addExternalTalk(database, {
      communityId: 1,
      meetingUrl: meeting,
      url: `${DECK}?slide=2`,
      title: 'Curated title',
      presenter: 'Curated speaker',
      playerUrl: null,
      addedBy: '722500',
      now: 10,
    }),
  ).toMatchObject({ kind: 'added' })
  await seedDeck(database, 'claim')
  await orm.insert(externalSlides).values({
    deck_id: 'claim',
    source_url: `${DECK}?ref=author`,
    normalized_url: `${DECK}?ref=author`,
    title: 'Author keynote',
    published_at: 11,
  })
  await seedTalkLink(database, { deckId: 'claim', url: meeting, kind: 'other' })
  // As the Worker before the migration wrote it: with its query.
  await orm.run(
    sql`UPDATE external_talks SET normalized_url = ${`${DECK}?slide=2`}`,
  )
  const listed = async () => (await open(env, '/link/meet.example/show')).text()
  expect(await listed()).toContain('Curated title')

  await applyMigrations(database, { after: BEFORE, until: MIGRATION })

  const html = await listed()
  expect(html).toContain('Author keynote')
  expect(html).toContain('href="/@alice/speakerdeck.com/kfly8/deck"')
  expect(html).not.toContain('Curated title')
  expect(
    await orm
      .select({ normalized: externalSlides.normalized_url })
      .from(externalSlides)
      .where(eq(externalSlides.deck_id, 'claim')),
  ).toEqual([{ normalized: DECK }])
})

test('F47-AC43: Given two registrations of one deck that the rule makes one, When the migration is applied, Then it stops and both registrations stay as they were', async () => {
  const { database, orm } = await before()
  const rows = [
    { deck_id: 'mine', normalized_url: `${DECK}?slide=2` },
    { deck_id: 'theirs', normalized_url: DECK },
  ]
  for (const row of rows) {
    await seedDeck(database, row.deck_id, row.deck_id)
    await orm.insert(externalSlides).values({
      ...row,
      source_url: row.normalized_url,
      title: 't',
    })
  }

  await expect(
    applyMigrations(database, { after: BEFORE, until: MIGRATION }),
  ).rejects.toThrow(/UNIQUE/u)

  expect(
    await orm
      .select({
        deck_id: externalSlides.deck_id,
        normalized_url: externalSlides.normalized_url,
      })
      .from(externalSlides)
      .orderBy(externalSlides.deck_id),
  ).toEqual(rows)
})
