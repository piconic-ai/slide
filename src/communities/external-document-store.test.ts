import { withoutBfMarks } from '../site/test-bf-marks'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { normalizedUrlOf } from '../links/normalize'
import { externalDocumentPath } from './external-document'
import { externalDocumentListings } from './external-document-store'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { externalTalks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  signIn,
  testEnv,
} from '../publication/test-support'
import { addExternalTalk } from './external-talk-store'
import { seedCommunity } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const url = 'https://talks.openwebconf.org/presentation/'

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
afterAll(() => platform.dispose())

test('F46-AC44: the same source in two meetings yields both visible placements and loses hidden ones', async () => {
  const key = normalizedUrlOf(url)
  for (const [year, created] of [
    ['2026', 2],
    ['2025', 1],
  ] as const) {
    const result = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: created,
      meetingUrl: 'https://events.openwebconf.org/' + year,
      url,
      title: year,
      presenter: '',
      playerUrl: null,
    })
    expect(result.kind).toBe('added')
  }
  const list = () => externalDocumentListings(env.DB, key)
  expect((await list()).map((row) => row.title)).toEqual(['2026', '2025'])
  await drizzle(env.DB)
    .update(externalTalks)
    .set({ hidden_at: 3 })
    .where(eq(externalTalks.title, '2026'))
  expect((await list()).map((row) => row.title)).toEqual(['2025'])
  const page = () =>
    server.fetch(new Request(TEST_ORIGIN + externalDocumentPath(url)), env)
  expect(await (await page()).text()).toContain('<h1>2025</h1>')
  await drizzle(env.DB)
    .update(externalTalks)
    .set({ hidden_at: 4 })
    .where(eq(externalTalks.title, '2025'))
  expect((await page()).status).toBe(404)
  expect(
    await externalDocumentListings(env.DB, 'https://unlisted.example/'),
  ).toEqual([])
})

test('F46-AC44: opening a registered Docswell URL renders the native frame, attribution and links', async () => {
  const source = 'https://www.docswell.com/s/person/ABC123-talk'
  const post = 'https://x.com/jack/status/20'
  const added = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 10,
    meetingUrl: 'https://events.openwebconf.org/2027',
    url: source,
    title: 'Docswell talk',
    presenter: 'Presenter',
    playerUrl: null,
    presenterPostUrl: post,
  })
  expect(added.kind).toBe('added')
  const open = (suffix: string) =>
    server.fetch(new Request(TEST_ORIGIN + '/view/' + suffix), env)
  const response = await open('docswell.com/s/person/ABC123-talk')
  expect(response.status).toBe(200)
  const body = await response.text()
  expect(body).toContain('src="https://www.docswell.com/slide/ABC123/embed"')
  expect(body).toContain('<h1>Docswell talk</h1>')
  const stylesheet = response.headers.get('X-Service-Stylesheet')
  expect(stylesheet).toMatch(/^\/components\/assets\/app\.[a-f0-9]+\.css$/u)
  expect(body).toContain('href="' + stylesheet + '"')
  expect(body).not.toContain('<style')
  expect(response.headers.get('Cache-Control')).toBe('no-store, no-transform')
  expect(response.headers.get('Content-Security-Policy')).toContain(
    "style-src 'self';",
  )
  expect(body).toContain('Presenter')
  expect(body).toContain('data-viewer-post="20"')
  expect(response.headers.get('Content-Security-Policy')).toMatch(
    /frame-src [^;]*https:\/\/platform\.twitter\.com/,
  )
  for (const href of [source, post, '/link/events.openwebconf.org/2027'])
    expect(body).toContain('href="' + href + '"')
  expect(body).not.toContain('id="previous"')
  expect((await open('docswell.com/s/person/ABC123-unknown')).status).toBe(404)
})

test('F46-AC44: a document keeps its own lang query when the reader switches the viewer language', async () => {
  const path = '/view/talks.openwebconf.org/localized?edition=2&lang=en'
  await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 11,
    meetingUrl: 'https://events.openwebconf.org/localized',
    url: 'https://talks.openwebconf.org/localized?edition=2&lang=en',
    title: 'Localized document',
    presenter: '',
    playerUrl: null,
  })
  const open = (path: string, cookie = '') =>
    server.fetch(
      new Request(TEST_ORIGIN + path, {
        headers: { cookie, 'Accept-Language': 'ja' },
      }),
      env,
    )
  const page = await open(path)
  const body = withoutBfMarks(await page.text())
  expect(page.status).toBe(200)
  expect(body).toContain('<html lang="ja"')
  expect(page.headers.get('Set-Cookie')).toBeNull()
  const href = /href="([^"]+)"[^>]*>\s*English/u
    .exec(body)?.[1]
    ?.replaceAll('&amp;', '&')
  expect(href).toBeDefined()
  const redirect = await open(href!)
  expect(redirect.status).toBe(302)
  expect(redirect.headers.get('Location')).toBe(path)
  const cookie = redirect.headers.get('Set-Cookie')?.split(';')[0]
  expect(cookie).toBeTruthy()
  expect(await (await open(path, cookie)).text()).toContain('<html lang="en"')
})

test('F46-AC44: a full source URL redirects to the canonical viewer', async () => {
  for (const scheme of ['https', 'http']) {
    const response = await server.fetch(
      new Request(
        TEST_ORIGIN +
          '/view/' +
          scheme +
          '://decks.gosu.ke/yapc-tokyo-2026?part=2',
      ),
      env,
    )
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe(
      '/view/decks.gosu.ke/yapc-tokyo-2026?part=2',
    )
  }
})

test('F47-AC13, F47-AC47: Given a community already lists a source, When its author registers, publishes, stops and deletes it, Then the old viewer shows the listing except while the slide is public', async () => {
  const url = 'https://docswell.com/s/person/XYZ123-claimed'
  const key = normalizedUrlOf(url)
  await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 99,
    meetingUrl: 'https://events.openwebconf.org/claimed',
    url,
    title: 'Community listing',
    presenter: 'Organizer credit',
    playerUrl: null,
  })
  const open = () =>
    server.fetch(new Request(TEST_ORIGIN + externalDocumentPath(url)), env)
  async function expectListing() {
    const response = await open()
    expect(response.status).toBe(200)
    expect(response.headers.get('Location')).toBeNull()
    const html = await response.text()
    expect(html).toContain('<h1>Community listing</h1>')
    expect(html).toContain('Organizer credit')
    expect(html).not.toContain('Author title')
    expect(html).not.toContain('Author description')
    expect(html).not.toContain('/@alice/docswell.com')
  }
  await expectListing()
  await seedDeck(env.DB, 'claimed-listing')
  await env.DB.prepare(
    "INSERT INTO external_slides (deck_id, source_url, normalized_url, title, original_description) VALUES (?, ?, ?, ?, 'Author description')",
  )
    .bind('claimed-listing', url, key, 'Author title')
    .run()
  await expectListing()
  await env.DB.prepare(
    'UPDATE external_slides SET published_at=100 WHERE deck_id=?',
  )
    .bind('claimed-listing')
    .run()
  expect((await open()).status).toBe(302)
  await env.DB.prepare(
    'UPDATE external_slides SET published_at=NULL WHERE deck_id=?',
  )
    .bind('claimed-listing')
    .run()
  await expectListing()
  await env.DB.prepare('UPDATE decks SET deleted_at=120 WHERE id=?')
    .bind('claimed-listing')
    .run()
  await expectListing()
})

test('F47-AC47: Given a draft registration no community lists, When a reader opens its viewer, Then it does not open', async () => {
  const url = 'https://docswell.com/s/person/XYZ123-unlisted'
  await seedDeck(env.DB, 'unlisted-claim')
  await env.DB.prepare(
    'INSERT INTO external_slides (deck_id, source_url, normalized_url, title) VALUES (?, ?, ?, ?)',
  )
    .bind('unlisted-claim', url, normalizedUrlOf(url), 'Unlisted title')
    .run()
  const response = await server.fetch(
    new Request(TEST_ORIGIN + externalDocumentPath(url)),
    env,
  )
  expect(response.status).toBe(404)
  expect(await response.text()).not.toContain('Unlisted title')
})
