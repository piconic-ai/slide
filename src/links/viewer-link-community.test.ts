import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from '../communities/test-communities'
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

test('F45-AC61: Given a community host and a shown link page, When the viewer opens, Then one row names the link and the community, and leads to the page', async () => {
  await community()
  await sharedArticle()
  const section = await viewerLinks()
  expect(section.match(/<a\b[^>]*>/g)).toEqual([
    `<a class="related-link" href="${pagePath}">`,
  ])
  expect(section).toMatch(/>Reading notes<[^]*>Readers</)
  expect(section.replace(/<[^>]*>/g, '')).not.toContain(host)
  expect(section).not.toContain(article.url)
  expect(section).not.toContain('このリンクを添えたスライド')
})

test('F45-AC61, F24-AC58: Given a second event, one of a community, When the viewer opens, Then its related link leads to the page of the event', async () => {
  await community()
  await seedTalkLink(db, {
    deckId: 'talk',
    url: 'https://luma.com/first',
    title: 'The first',
  })
  await seedTalkLink(db, {
    deckId: 'talk',
    url: `https://${host}/event/42/`,
    title: 'Reading meetup',
  })
  const section = await viewerLinks()
  expect(section).toContain(
    '<a class="related-link" href="/link/connpass.com/event/42">',
  )
  expect(section).toMatch(/>Reading meetup<[^]*>Readers</)
})

test('F45-AC62: Given a community link on slides only their author may open, When the author opens the viewer, Then it leads to the site alone, and names that', async () => {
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
  expect(section).toContain(`<p class="related-link-under">${host}</p>`)
  expect(section).not.toContain('Readers')
})

test('F45-AC65: Given a shared article in no community, When the viewer opens, Then its row leads to the site, and under the name of the site stands the way to its page', async () => {
  await sharedArticle()
  const section = await viewerLinks()
  expect(section.match(/<a\b[^>]*>/g)).toEqual([
    expect.stringContaining(`class="related-link" href="${article.url}"`),
    `<a class="related-link-page" href="${pagePath}">`,
  ])
  expect(section).toMatch(
    new RegExp(
      `<p class="related-link-under">${host}</p><p[^>]*><a[^>]*>このリンクを添えたスライド</a>`,
    ),
  )
})

test('F45-AC61: Given a community link with no title, When the viewer opens, Then the site stands where the title would be, once', async () => {
  await community()
  await seedTalkLink(db, {
    deckId: 'talk',
    kind: 'article',
    url: `https://${host}/notes`,
  })
  const section = await viewerLinks()
  expect(section).toContain(`<span class="related-link-title">${host}</span>`)
  expect(section.replace(/<[^>]*>/g, '').split(host)).toHaveLength(2)
})
