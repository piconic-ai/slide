import { compactCardNames } from '../site/test-compact-cards'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  accounts,
  blocks,
  events,
  lumaEventAliases,
  suspensions,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedTalkLink } from '../communities/test-communities'
import { eventRefOf } from '../events/event-url'
import { resetFeeds } from '../feeds/test-feeds'
import {
  OWNER_ID,
  resetTables,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { listLinks, setLinkKind } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let owner = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await resetFeeds(db)
  owner = await signIn(env)
})
afterAll(() => platform.dispose())

const open = (path: string, headers: Record<string, string> = {}) =>
  server.fetch(new Request(`${TEST_ORIGIN}${path}`, { headers }), env)
const flat = async (response: Response) =>
  (await response.text()).replace(/\s+/g, ' ')
const add = (deck: string, url: string) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/${deck}/links`, {
      method: 'POST',
      headers: {
        Cookie: owner,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ url, title: '' }).toString(),
    }),
    env,
  )
/** A public deck with one link, made an event as the tool does. */
async function seedEventOfAnotherSite(deck: string, url: string) {
  await seedPublic(db, deck, 100, deck)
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
const KANAGAWA = '/link/connpass.com/event/410635'
const NOINDEX = 'noindex, nofollow'

test.each([
  '/link/https://kanagawapm.connpass.com/event/410635/',
  '/link/http://connpass.com/event/410635',
  // What a proxy that makes `//` one slash would hand over.
  '/link/https:/connpass.com/event/410635/',
  '/link/CONNPASS.com/event/410635',
  '/link/www.connpass.com/event/410635',
  '/link/connpass.com/event/410635/',
  '/link/connpass.com/event/410635?utm_source=x',
  '/link/https%3A%2F%2Fconnpass.com%2Fevent%2F410635%2F%3Futm_source%3Dx',
  // F45-AC35: a connpass address is looked up without its query.
  '/link/connpass.com/event/0410635?day=1&lang=en',
])(
  'F45-AC31: Given %s, another way of writing one address, When opened, Then it moves for good to the one path without a scheme',
  async (path) => {
    const response = await open(path)
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(KANAGAWA)
    expect(response.headers.get('Set-Cookie')).toBeNull()
  },
)

test.each([
  ['/link/%', 404],
  [KANAGAWA + '/', 301],
  [KANAGAWA, 403],
] as const)(
  'F45-AC13 F45-AC31: Given a suspended reader, When opening %s, Then the route returns %s',
  async (path, status) => {
    await drizzle(db).insert(suspensions).values({
      user_id: OWNER_ID,
      reason: 'test',
      suspended_at: 1,
      suspended_by: 'operator',
    })
    const response = await open(path, { Cookie: owner })
    expect(response.status).toBe(status)
    if (status === 301) expect(response.headers.get('Location')).toBe(KANAGAWA)
  },
)

test('F45-AC31: Given an address of another site written with a scheme, www., a trailing slash and a tracking query, When opened, Then it moves to the one path, its own query kept', async () => {
  const response = await open(
    '/link/https://WWW.Example.com/a/?utm_source=x&b=1',
  )
  expect(response.status).toBe(301)
  expect(response.headers.get('Location')).toBe('/link/example.com/a?b=1')
})

test('F45-AC36: Given an event with a public slide, When its /link/ page opens, Then it shows what the event page shows, may be indexed, names no page by ?lang= and switches the language through /link', async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await add('talk', 'https://kanagawapm.connpass.com/event/410635/')
  const response = await open(KANAGAWA)
  expect(response.status).toBe(200)
  expect(response.headers.get('X-Robots-Tag')).toBeNull()
  expect(response.headers.get('Link')).toBeNull()
  const body = await flat(response)
  const stylesheet = response.headers.get('X-Service-Stylesheet')
  expect(stylesheet).toMatch(/^\/components\/assets\/app\.[a-f0-9]+\.css$/)
  expect(body).toContain(`href="${stylesheet}" data-service-stylesheet`)
  expect(body).not.toContain('<style')
  expect(response.headers.get('Content-Security-Policy')).toContain(
    "style-src 'self'",
  )
  expect(compactCardNames(body)).toContain('Owner talk')
  expect(body).toContain('href="https://kanagawapm.connpass.com/event/410635/"')
  // F45-AC59: the switch comes back to this page.
  expect(body).toContain(
    'href="/link?to=%2Flink%2Fconnpass.com%2Fevent%2F410635&amp;lang=en"',
  )
})

test('F53-AC11, F53-AC12: Given a gathering, When its page is read by nobody in particular and by somebody signed in, Then the browser of either may keep it, and no shared cache', async () => {
  await seedPublic(db, 'talk', 100, 'Owner talk')
  await add('talk', 'https://kanagawapm.connpass.com/event/410635/')
  const kept = async (headers?: Record<string, string>) => {
    const response = await open(KANAGAWA, headers)
    expect(response.status).toBe(200)
    expect(response.headers.get('Vary')).toContain('Cookie')
    return response.headers.get('Cache-Control')
  }
  expect(await kept()).toMatch(/^private, no-cache\b/)
  expect(await kept({ Cookie: owner })).toMatch(/^private, no-cache\b/)
})

test('F45-AC40: Given an event whose only slide is a draft, and an address no one wrote, When their /link/ pages open, Then both answer 404 with the same guidance', async () => {
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await add('draft', 'https://connpass.com/event/410635/')
  for (const path of [KANAGAWA, '/link/example.com/nobody']) {
    const response = await open(path)
    expect(response.status).toBe(404)
    const body = await flat(response)
    expect(body).not.toContain('<style')
    expect(response.headers.get('Cache-Control')).toContain('no-cache')
    expect(response.headers.get('Content-Security-Policy')).toContain(
      "style-src 'self'",
    )
    expect(body).toContain('<h1>この URL の集まりは、まだありません</h1>')
    expect(body).toContain('スライドの関連リンクにこの URL を足すと')
    expect(body).not.toContain('class="deck-cover-name"')
  }
  const english = await flat(
    await open('/link/example.com/nobody', { 'Accept-Language': 'en' }),
  )
  expect(english).toContain('<h1>Nothing is gathered at this URL yet</h1>')
})

test('F45-AC29: Given an address no slides are gathered at, When its page opens, Then it is not to be indexed and the address is text, its marks written as text, and no link', async () => {
  const response = await open(`/link/example.com/a?x=1&y='<b>"`)
  expect(response.status).toBe(404)
  expect(response.headers.get('X-Robots-Tag')).toBe(NOINDEX)
  const body = await flat(response)
  expect(body).toContain(
    '<p class="link-missing-address">https://example.com/a?x=1&amp;y=%27%3Cb%3E%22</p>',
  )
  expect(body).not.toMatch(/href="[^"]*example\.com(?!%2F)[^"]*"/)
  expect(body).not.toContain('<b>')
  expect(body).toContain(
    'href="/link?to=%2Flink%2Fexample.com%2Fa%3Fx%3D1%26y%3D%2527%253Cb%253E%2522&amp;lang=en"',
  )
})

test.each([
  '/link/javascript:alert(1)//secret-word',
  '/link/data:text/html,secret-word',
  '/link/mailto:secret-word@example.com',
  '/link/ftp://example.com/secret-word',
  '/link/https://user:pw@example.com/secret-word',
  '/link/https://exa mple.com/secret-word',
  '/link/https%3A%2F%2Fexample.com%2Fsecret-word%ZZ',
  `/link/example.com/secret-word/${'a'.repeat(2100)}`,
  '/link/',
])(
  'F45-AC13: Given %s, which is not an https address to read, When opened, Then it answers the common 404 and what was written is in no text and no href',
  async (path) => {
    const response = await open(path)
    expect(response.status).toBe(404)
    expect(response.headers.get('X-Robots-Tag')).toBe(NOINDEX)
    const body = await flat(response)
    expect(body).toContain('<h1>ページが見つかりません</h1>')
    expect(body).not.toMatch(/secret-word|example\.com|alert/)
    expect(body).toContain('href="/link?lang=en"')
  },
)

test('F45-AC26: Given a Luma id a feed paired with a name, When the /link/ page of the id opens, Then it moves to the page of the name; an id no feed told stays where it is', async () => {
  await drizzle(db).insert(lumaEventAliases).values({
    alias_key: 'https://luma.com/event/evt-AbC123',
    event_key: 'https://luma.com/Tokyo-Meetup',
    added_at: 1,
  })
  const paired = await open('/link/luma.com/event/evt-AbC123')
  expect(paired.status).toBe(301)
  expect(paired.headers.get('Location')).toBe('/link/luma.com/Tokyo-Meetup')
  expect(
    (await open('/link/lu.ma/event/evt-AbC123')).headers.get('Location'),
  ).toBe('/link/luma.com/event/evt-AbC123')
  expect((await open('/link/luma.com/event/evt-Other1')).status).toBe(404)
})

test("F45-AC33: Given a /link/ address whose own query has lang, When opened, Then the query stays the link's, the screen language is the cookie's and no cookie is written", async () => {
  const path = '/link/example.com/a?lang=ja'
  const response = await open(path, { Cookie: 'language=en' })
  expect(response.headers.get('Set-Cookie')).toBeNull()
  const body = await flat(response)
  expect(body).toContain('<html lang="en">')
  expect(body).toContain('https://example.com/a?lang=ja</p>')
  expect(await flat(await open('/link/example.com/a?lang=en'))).toContain(
    '<html lang="ja">',
  )
})

test("F45-AC8: Given a /link/ address with a query, When opened, Then the whole query is read as the address's own and none as the service's", async () => {
  const body = await flat(await open('/link/example.com/a?lang=en&to=/x&v=2'))
  expect(body).toContain('https://example.com/a?lang=en&amp;to=/x&amp;v=2</p>')
})

test('F45-AC59: Given the language switch of a /link/ page, When followed, Then the choice is kept in the cookie and the reader is sent back to the page', async () => {
  const response = await open(
    `/link?to=${encodeURIComponent('/link/example.com/a?b=1&lang=ja')}&lang=en`,
  )
  expect(response.status).toBe(302)
  expect(response.headers.get('Location')).toBe(
    '/link/example.com/a?b=1&lang=ja',
  )
  expect(response.headers.get('Set-Cookie')).toMatch(/^language=en;/)
})

test("F45-AC59: Given the language switch of the page of an event of another site kept with www., When followed, Then the reader is sent back to that event's page, www. and all", async () => {
  const response = await open(
    `/link?to=${encodeURIComponent('/link/www.example.com/conf')}&lang=en`,
  )
  expect(response.status).toBe(302)
  expect(response.headers.get('Location')).toBe('/link/www.example.com/conf')
  // Any other way of writing an address goes to its one path.
  const other = await open(
    `/link?to=${encodeURIComponent('/link/www.example.com/conf/')}&lang=en`,
  )
  expect(other.headers.get('Location')).toBe('/link/example.com/conf')
})

test.each([
  '',
  '?lang=en',
  '?to=',
  '?to=/',
  '?to=/link',
  '?to=/link/',
  '?to=/linker/example.com',
  '?to=//evil.example/link/a',
  '?to=https://evil.example/link/a',
  '?to=/link/../my/slides',
  '?to=/link/javascript:alert(1)',
  '?to=/link/user@evil.example',
  '?to=%5C%5Cevil.example',
])(
  'F45-AC59: Given /link%s, which names no page of links to go back to, When opened, Then it is not found and leads nowhere',
  async (query) => {
    const response = await open(`/link${query}`)
    expect(response.status).toBe(404)
    expect(response.headers.get('Location')).toBeNull()
    expect(response.headers.get('X-Robots-Tag')).toBe(NOINDEX)
  },
)

test.each([
  ['/link///evil.example/a', '/link/evil.example/a'],
  ['/link/%5C%5Cevil.example%5Ca', '/link/evil.example/a'],
  ['/link/https://evil.example', '/link/evil.example/'],
  ['/link/%2F%2Fevil.example', '/link/evil.example/'],
])(
  'F45-AC59: Given /link?to=%s, written to pass for a way out, When opened, Then the reader stays on this site, at the page of links of that address',
  async (to, location) => {
    const response = await open(`/link?to=${to}`)
    expect(response.status).toBe(302)
    expect(response.headers.get('Location')).toBe(location)
  },
)

test('F45-AC35: Given events of another site kept with and without www., When their /link/ pages open, Then each has its own page at the address as written, and other ways of writing move there', async () => {
  await seedEventOfAnotherSite('with-www', 'https://www.example.com/conf/')
  await seedEventOfAnotherSite('without', 'https://example.com/conf')
  await seedEventOfAnotherSite('meet', 'https://example.org/Meet')
  const withWww = await open('/link/www.example.com/conf')
  expect(withWww.status).toBe(200)
  const withBody = await flat(withWww)
  expect(compactCardNames(withBody)).toContain('with-www')
  expect(compactCardNames(withBody)).not.toContain('without')
  // The language switch comes back to this page, not to the other event's.
  expect(withBody).toContain(
    `/link?to=${encodeURIComponent('/link/www.example.com/conf')}`,
  )
  const without = await flat(await open('/link/example.com/conf'))
  expect(compactCardNames(without)).toContain('without')
  expect(compactCardNames(without)).not.toContain('with-www')
  const written = await open('/link/https://WWW.example.com/conf/?utm_source=x')
  expect(written.status).toBe(301)
  expect(written.headers.get('Location')).toBe('/link/www.example.com/conf')
  expect((await open('/link/example.org/Meet')).status).toBe(200)
  expect((await open('/link/example.org/meet')).status).toBe(404)
  expect((await open('/link/example.com/conf?day=1')).status).toBe(404)
  expect((await open('/link/example.com/conf/2026')).status).toBe(404)
})

test('F45-AC35: Given no event kept with www., When the www. path opens, Then it moves to the one path, and the event kept without www. is there', async () => {
  await seedEventOfAnotherSite('without', 'https://example.com/conf')
  const written = await open('/link/www.example.com/conf')
  expect(written.status).toBe(301)
  expect(written.headers.get('Location')).toBe('/link/example.com/conf')
  expect((await open('/link/example.com/conf')).status).toBe(200)
})

test('F45-AC15: Given events of another site kept with and without www. by two authors, When a viewer who blocked the author of the www. one opens its address, Then the page of that event stays there with none of its talks, and does not move to the other event; others still see the talk', async () => {
  await drizzle(db)
    .insert(accounts)
    .values({ user_id: '2', handle: 'bob', created_at: 1 })
  await seedPublic(db, 'with-www', 100, 'with-www', '2')
  await seedTalkLink(db, {
    deckId: 'with-www',
    url: 'https://www.example.com/conf',
    owner: '2',
  })
  await seedEventOfAnotherSite('without', 'https://example.com/conf')
  await drizzle(db)
    .insert(blocks)
    .values({ blocker_user_id: OWNER_ID, blocked_user_id: '2', created_at: 1 })

  const hidden = await open('/link/www.example.com/conf', { Cookie: owner })
  expect(hidden.status).toBe(200)
  expect(hidden.headers.get('Location')).toBeNull()
  const hiddenBody = await flat(hidden)
  expect(compactCardNames(hiddenBody)).not.toContain('with-www')
  expect(compactCardNames(hiddenBody)).not.toContain('without')
  // The language switch goes back to the event's own address.
  expect(hiddenBody).toContain(encodeURIComponent('/link/www.example.com/conf'))
  expect(hiddenBody).not.toContain(encodeURIComponent('/link/example.com/conf'))
  // Written another way, it moves to its own path, as it does for anyone.
  const written = await open(
    '/link/https://www.example.com/conf/?utm_source=x',
    { Cookie: owner },
  )
  expect(written.status).toBe(301)
  expect(written.headers.get('Location')).toBe('/link/www.example.com/conf')
  expect((await open('/link/example.com/conf', { Cookie: owner })).status).toBe(
    200,
  )
  const other = await open('/link/www.example.com/conf')
  expect(other.status).toBe(200)
  expect(compactCardNames(await flat(other))).toContain('with-www')
})

test('F45-AC40: Given an event of another site kept with www. whose only slide is a draft, When the www. path opens, Then it moves like an address no one wrote', async () => {
  await seedDeck(db, 'draft')
  await seedDeployment(db, 'draft')
  await add('draft', 'https://www.example.com/conf')
  const [link] = await listLinks(db, 'draft')
  await setLinkKind(db, {
    deckId: 'draft',
    ownerUserId: OWNER_ID,
    linkId: link!.id,
    kinding: {
      kind: 'event',
      event: eventRefOf('https://www.example.com/conf')!,
    },
    now: 1,
  })
  const drafted = await open('/link/www.example.com/conf')
  const unknown = await open('/link/www.example.net/conf')
  expect(drafted.status).toBe(unknown.status)
  expect(drafted.headers.get('Location')).toBe('/link/example.com/conf')
  expect(unknown.headers.get('Location')).toBe('/link/example.net/conf')
})

test.each([
  [
    'https://loom.com/embed/x',
    '/link/loom.com/embed/x',
    '/link/loom.com/share/x',
  ],
  [
    'https://vimeo.com/123/abc',
    '/link/vimeo.com/123/abc',
    '/link/vimeo.com/123?h=abc',
  ],
])(
  'F45-AC35: Given %s made an event by the tool, When %s opens, Then its page is there, other ways of writing it move there, and the compared form %s is another address',
  async (url, path, compared) => {
    await seedEventOfAnotherSite('talk', url)
    const page = await open(path)
    expect(page.status).toBe(200)
    expect(compactCardNames(await flat(page))).toContain('talk')
    const written = await open(`/link/${url}/`)
    expect(written.status).toBe(301)
    expect(written.headers.get('Location')).toBe(path)
    expect((await open(compared)).status).toBe(404)
  },
)

test('F45-AC59: Given the switch of the page of an event of another site, When followed, Then the reader comes back to the address as written', async () => {
  const response = await open(
    `/link?to=${encodeURIComponent('/link/www.example.com/conf')}&lang=en`,
  )
  expect(response.status).toBe(302)
  expect(response.headers.get('Location')).toBe('/link/www.example.com/conf')
})

test('F45-AC9: Given an event of another site kept with www., When /events/:id opens, Then it moves for good to the path with it, where the event is found', async () => {
  await seedEventOfAnotherSite('conf', 'https://www.example.com/conf/')
  const [event] = await drizzle(db).select().from(events)
  const moved = await open(`/events/${event!.id}`)
  expect(moved.status).toBe(301)
  expect(moved.headers.get('Location')).toBe('/link/www.example.com/conf')
  expect(moved.headers.get('X-Robots-Tag')).toBe(NOINDEX)
  expect((await open('/link/www.example.com/conf')).status).toBe(200)
})

test('F30-AC74: Given /@link, When opened, Then no profile answers there', async () => {
  expect((await open('/@link')).status).toBe(404)
})
