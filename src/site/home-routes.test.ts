import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { mute } from '../mutes/store'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

// The page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
// A session cookie is looked up before the page is marked for it.
beforeAll(() => applyMigrations(platform.env.DB))
afterAll(() => platform.dispose())

const get = (headers: Record<string, string> = {}) =>
  server.fetch(new Request(`${TEST_ORIGIN}/`, { headers }), env)

test('Given the built top page, When it is requested, Then the initial HTML is served with the page headers', async () => {
  const response = await get()
  expect(response.status).toBe(200)
  const policy = response.headers.get('Content-Security-Policy') ?? ''
  expect(policy).toContain("script-src 'self'")
  expect(policy).toContain("connect-src 'self'")
  expect(response.headers.get('Cache-Control')).toBe('no-cache, no-transform')
  expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
  expect(response.headers.get('X-Frame-Options')).toBe('DENY')
  const page = (await response.text()).replace(/<!--[^>]*-->/g, '')
  // No explanation: the page is the gatherings and their slides (F44-AC37).
  // Its one h1 is the service's name, which is only read out.
  expect(page.match(/<h1[\s>]/g)).toHaveLength(1)
  expect(page).toContain('<h1 class="visually-hidden">slide.community</h1>')
  expect(page).toContain('<title>slide.community</title>')
  const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'))
  // Nothing to choose a list by (F44-AC45), and nothing else to wait for.
  expect(main).not.toMatch(/role="tab|aria-busy/)
  // The place to drop slides is /upload. Here its frame comes only with a file
  // that is held over the page (F22-AC60).
  expect(main).not.toContain('data-drop-zone')
  expect(main).toMatch(/<div class="home-drop"[^>]* hidden/)
  expect(main).not.toContain('自分のスライド')
  expect(main).toContain('<div class="page page-wide home">')
  expect(page).not.toMatch(/<style[\s>]/)
  // The first scope uses no colour block and no cut-paper shape.
  expect(page).not.toMatch(/class="[^"]*(color-block|block-shape)/)
  for (const gone of ['id="touch"', 'id="learn"', 'id="gather"', 'mock-slide'])
    expect(page).not.toContain(gone)
})

test('F03-AC251: Given the top page asked for with a query, When it is opened, Then the way to the other language keeps the query, but not how much the page showed', async () => {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/?ref=a%26b&more=ps&lang=ja`),
    env,
  )
  const header = (await response.text()).split('</header>')[0]
  expect(header).toContain('href="/?ref=a%26b&amp;lang=en"')
  expect(await (await get()).text()).toContain('href="/?lang=en"')
})

test('F03-AC242: Given the top page, When its address is shared, Then it is named after the service and shown by the picture of the logo', async () => {
  const page = await (await get()).text()
  const said = (property: string) =>
    page.match(`<meta property="${property}" content="([^"]*)"`)?.[1]
  expect(said('og:title')).toBe('slide.community')
  expect(said('og:url')).toBe('https://slide.community/')
  const picture = new URL(said('og:image') ?? '')
  expect(picture.origin).toBe('https://slide.community')
  const response = await server.fetch(
    new Request(TEST_ORIGIN + picture.pathname),
    env,
  )
  expect(response.headers.get('Content-Type')).toBe('image/png')
  const head = new DataView(await response.arrayBuffer())
  expect([head.getUint32(16), head.getUint32(20)]).toEqual([1200, 630])
})

test('F44-AC48: Given a top page with nothing on it yet, When it is opened, Then nothing stands in for what will be there, and it loads the script of every part that can', async () => {
  const page = await (await get()).text()
  const [, content] = page.split('<main')
  expect(content).not.toMatch(
    /<section|class="[^"]*(slide|poster|newcomer|words)/,
  )
  for (const part of [
    'HomeDrop',
    'MorePosters',
    'HomeSlides',
    'CompactSlideCover',
    'ListTitles',
    'TranslatedImages',
    'FollowPlus',
  ])
    expect(page).toMatch(
      new RegExp(
        `<script type="module" src="/components/assets/components/${part}\\.tsx-[^"]+\\.js">`,
      ),
    )
})

test('Given the top page was seen, When it is revalidated with its ETag, Then it answers 304 with the page headers', async () => {
  const etag = (await get()).headers.get('ETag') ?? ''
  expect(etag).not.toBe('')
  const revalidated = await get({ 'If-None-Match': etag })
  expect(revalidated.status).toBe(304)
  expect(revalidated.headers.get('Content-Security-Policy')).toContain(
    "connect-src 'self'",
  )
  // Caches merge a 304's headers into the stored page, which stays indexable.
  expect(revalidated.headers.get('X-Robots-Tag')).toBeNull()
})

const OWNER_COOKIE_HEADER = { Cookie: '__Host-slide_owner=anything' }

test('Given a visitor with a session cookie, When the top page is requested, Then it comes without the ETag of the file for everyone, 304 is never answered, and both are kept apart by Cookie', async () => {
  expect((await get()).headers.get('Vary')).toContain('Cookie')
  const etag = (await get()).headers.get('ETag') ?? ''
  const response = await get({ ...OWNER_COOKIE_HEADER, 'If-None-Match': etag })
  expect(response.status).toBe(200)
  expect(response.headers.get('ETag')).toBeNull()
  expect(response.headers.get('Cache-Control')).toContain('private, no-cache')
  expect(response.headers.get('Vary')).toContain('Cookie')
  expect(response.headers.get('Content-Security-Policy')).toContain(
    "connect-src 'self'",
  )
})

test('F44-AC42, F44-AC48, F44-AC50: Given a changing public list and a muted author, When readers open the home page, Then the raw HTML contains the newest zero to five visible slides and its validator follows them', async () => {
  const db = env.DB
  await signIn(env)
  const reader = await signIn(env, 'reader', { id: 'reader' })
  async function cards(headers: Record<string, string> = {}) {
    const response = await get(headers)
    expect(response.status).toBe(200)
    const html = await response.text()
    return {
      hrefs: Array.from(
        html.matchAll(
          /class="card-cover compact-slide slide"[^>]* href="([^"]+)"/g,
        ),
        (match) => match[1],
      ),
      etag: response.headers.get('ETag') ?? '',
      html,
    }
  }
  const empty = await cards()
  expect(empty.hrefs).toEqual([])
  await seedPublic(db, 'first', 10, 'First')
  const one = await cards({ 'If-None-Match': empty.etag })
  expect(one.hrefs).toEqual(['/@owner/first'])
  expect(one.etag).not.toBe(empty.etag)
  const newer = Array.from({ length: 4 }, (_, index) => `second-${index}`)
  for (const [index, id] of newer.entries())
    await seedPublic(db, id, 20 + index, `Second ${index}`)
  await seedPublic(db, 'third', 100, 'Third', 'reader')
  const two = await cards({ 'If-None-Match': one.etag })
  expect(two.hrefs).toEqual([
    '/@reader/third',
    ...newer.toReversed().map((id) => `/@owner/${id}`),
  ])
  expect(two.html).not.toContain('/@owner/first"')
  expect(await mute(db, { muter: 'reader', muted: OWNER_ID, now: 40 })).toBe(
    true,
  )
  const filtered = await cards({ Cookie: reader, 'If-None-Match': two.etag })
  expect(filtered.hrefs).toEqual(['/@reader/third'])
  expect(filtered.html).not.toContain('/@owner/second')
  expect(filtered.etag).toBe('')
})
