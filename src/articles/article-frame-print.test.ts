import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const viewer = TEST_ORIGIN + '/@owner/talk'
const pages = Array.from({ length: 25 }, (_, index) => index + 1)
const restricted = TEST_ORIGIN + '/@owner/restricted/2'
let owner: string
let own: string
let other: string

beforeAll(async () => {
  await applyMigrations(env.DB)
  owner = await signIn(env)
  own = await seedPublic(env.DB, 'talk', 1, 'Talk')
  other = await seedPublic(env.DB, 'other', 2, 'Other')
  await seedDeck(env.DB, 'restricted')
  await seedDeployment(env.DB, 'restricted')
  await keepArticle(env.DB, {
    deckId: 'talk',
    body: [
      ...pages.map((n) => viewer + '/' + String(n).padStart(3, '0')),
      TEST_ORIGIN + '/@owner/other/2',
      restricted,
    ].join('\n\n'),
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

async function article(cookie = '') {
  const request = new Request(viewer, { headers: { Cookie: cookie } })
  const response = await server.fetch(request, env)
  expect(response.status).toBe(200)
  const html = await response.text()
  const match = /<section class="viewer-article"[\s\S]*?<\/section>/.exec(html)
  return match?.[0] ?? ''
}

test('F26-AC121, F26-AC125: Given 25 public pages and two other decks, When a reader opens the article, Then only the 25 frame links contain canonical absolute print URLs', async () => {
  const html = await article()
  const boxes = html.match(/<div data-article-frame="[^"]+"[^>]*>.*?<\/div>/g)
  expect(boxes).toHaveLength(25)
  expect(html.match(/class="article-embed-print-url"/g)).toHaveLength(25)
  for (const n of pages) {
    const box = boxes![n - 1]
    expect(box).toContain(`data-article-frame-page="${n}"`)
    expect(box).toContain(`href="/@owner/talk/${n}"`)
    expect(box).toContain(
      `<span class="article-embed-print-url">${viewer}/${n}</span></a>`,
    )
  }
  expect(html).toContain(`src="/covers/${other}/2.jpg"`)
  expect(html).toContain(
    `<a href="${restricted}" rel="noopener nofollow ugc">${restricted}</a>`,
  )
})

test('F26-AC121, F26-AC124: Given an author viewing image embeds, When the article opens, Then the images have no print URLs', async () => {
  const html = await article(owner)
  expect(html).toContain(`src="/covers/${own}/25.jpg"`)
  expect(html).toContain(`src="/covers/${other}/2.jpg"`)
  expect(html).not.toContain('article-embed-print-url')
})
