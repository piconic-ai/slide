import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
import { communities } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { viewerStyle } from '../share/viewer-style'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await signIn(env)
  await seedPublic(db, 'talk', 100, 'Talk')
})
afterAll(() => platform.dispose())

const host = 'group.connpass.com'
const article = {
  kind: 'article',
  url: `https://${host}/notes`,
  title: 'Reading notes',
} as const
const pagePath = `/link/${host}/notes`
const community = () =>
  seedCommunity(db, {
    id: 77,
    handle: 'readers',
    name: 'Readers',
    links: [`https://${host}/`],
  })

async function sharedArticle() {
  await signIn(env, 'other', { id: '2' })
  await seedPublic(db, 'reply', 200, 'Reply', '2')
  await seedTalkLink(db, { deckId: 'reply', owner: '2', ...article })
  await seedTalkLink(db, { deckId: 'talk', ...article })
}

async function viewerLinks() {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/@owner/talk`),
    env,
  )
  expect(response.status).toBe(200)
  const html = withoutBfMarks(await response.text())
  const section =
    /<section class="related-links"[^>]*>([\s\S]*?)<\/section>/.exec(html)
  expect(section).not.toBeNull()
  return section?.[1] ?? ''
}

test('F45-AC45: Given a community host and a shown link page, When the viewer opens, Then one internal card shows the community and link label', async () => {
  await community()
  await sharedArticle()
  const section = await viewerLinks()
  expect(section.match(/<a\b[^>]*>/g)).toEqual([
    `<a class="related-link-card" href="${pagePath}" title="Readers Reading notes">`,
  ])
  expect(section).toMatch(/>Readers<[^]*>Reading notes<[^]*<\/a>/)
  expect(section.replace(/<[^>]*>/g, '')).not.toContain(host)
  expect(section).not.toContain(article.url)
  expect(section).not.toContain('このリンクを添えたスライド')
  expect(section).not.toMatch(/\sstyle\s*=|display\s*:\s*contents/i)
  expect(String(viewerStyle)).not.toMatch(
    /\.related-link-card\b[^{}]*\{[^{}]*display:\s*contents/i,
  )
})

test('F45-AC45: Given an event in a community, When the viewer opens, Then its related link is a card leading to the event page', async () => {
  await community()
  await seedTalkLink(db, {
    deckId: 'talk',
    url: `https://${host}/event/42/`,
    title: 'Reading meetup',
  })
  const section = await viewerLinks()
  expect(section).toContain(
    '<a class="related-link-card" href="/link/connpass.com/event/42" title="Readers Reading meetup">',
  )
  expect(section).toMatch(/>Readers<[^]*>Reading meetup<[^]*<\/a>/)
})

test('F45-AC46: Given a community with no logo, When a logo is added, Then the card replaces its colored initial with the logo image', async () => {
  await community()
  await sharedArticle()
  expect(await viewerLinks()).toMatch(
    /<span class="community-logo community-logo-48 tone-red [^"]*"[^>]*>R<\/span>/,
  )
  await drizzle(db)
    .update(communities)
    .set({ logo_at: 123 })
    .where(eq(communities.id, 77))
  const section = await viewerLinks()
  expect(section).toMatch(/<img\b[^>]*src="\/communities\/77\/logo\?v=123"/)
  expect(section).not.toContain('>R</span>')
})

test('F45-AC47: Given a community link on slides only their author may open, When the author opens the viewer, Then it is the external chip only, with no card and no link to a page', async () => {
  await community()
  await seedDeck(db, 'draft')
  const deployment = await seedDeployment(db, 'draft')
  await seedTalkLink(db, { deckId: 'draft', ...article })
  const owner = await signIn(env)
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/@owner/draft?v=${deployment}`, {
      headers: { Cookie: owner },
    }),
    env,
  )
  expect(response.status).toBe(200)
  const section =
    /<section class="related-links"[\s\S]*?<\/section>/.exec(
      withoutBfMarks(await response.text()),
    )?.[0] ?? ''
  expect(section.match(/<a\b[^>]*>/g)).toEqual([
    expect.stringContaining(`class="related-link" href="${article.url}"`),
  ])
  expect(section).not.toContain('related-link-card')
})

test('F45-AC44: Given a shared article in no community, When the viewer opens, Then the external chip and the link to its page appear, and no card', async () => {
  await sharedArticle()
  const section = await viewerLinks()
  expect(section).not.toContain('related-link-card')
  expect(section.match(/<a\b[^>]*>/g)).toEqual([
    expect.stringContaining(`class="related-link" href="${article.url}"`),
    `<a class="related-link-page" href="${pagePath}">`,
  ])
  expect(section).toContain('このリンクを添えたスライド')
})

test('F45-AC45: Given a community link with no title, When the viewer opens, Then the card shows the site name where the title would be, once', async () => {
  await community()
  await seedTalkLink(db, {
    deckId: 'talk',
    kind: 'article',
    url: `https://${host}/notes`,
  })
  const section = await viewerLinks()
  expect(section).toContain('class="related-link-card"')
  expect(section).toContain(`<strong>${host}</strong>`)
  expect(section.replace(/<[^>]*>/g, '').split(host)).toHaveLength(2)
})
