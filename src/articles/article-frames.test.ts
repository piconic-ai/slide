import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { decks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { deploymentOrigin } from '../preview/origin'
import {
  resetTables,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { resolveEmbeds } from './embed-store'
import { embeddedPages, renderArticle } from './markdown'
import { keepArticle } from './store'
import { viewerArticleSection } from './viewer-article'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const viewer = TEST_ORIGIN + '/@owner/talk'
const editor = TEST_ORIGIN + '/my/slides/talk/article'
const body = viewer + '/3'
const origin = (id: string) => deploymentOrigin(new URL(env.CONTENT_ORIGIN), id)
let owner: string
let id: string

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  owner = await signIn(env)
  id = await seedPublic(db, 'talk', 1, 'Talk')
  await keepArticle(db, {
    deckId: 'talk',
    body,
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

const open = (url = viewer, cookie = '', preview = false) =>
  server.fetch(
    new Request(url, {
      headers: {
        Cookie: cookie,
        'Accept-Language': 'ja',
        ...(preview ? { Origin: TEST_ORIGIN } : {}),
      },
      method: preview ? 'POST' : 'GET',
      body: preview
        ? new URLSearchParams({ action: 'preview', body })
        : undefined,
    }),
    env,
  )

async function section(response: Response) {
  expect(response.status).toBe(200)
  const html = await response.text()
  const match = /<section class="viewer-article"[\s\S]*?<\/section>/.exec(html)
  expect(match).not.toBeNull()
  return match?.[0] ?? ''
}

test('F26-AC122, F50-AC205: Given a public article, When a reader opens it, Then the current page box replaces the image under the same frame policy', async () => {
  const response = await open()
  const policy = response.headers.get('content-security-policy')
  expect(policy?.match(/frame-src [^;]+/)?.[0]).toBe(
    `frame-src ${origin(id)} 'self'`,
  )
  const article = await section(response)
  expect(article).toContain(
    `<div data-article-frame="${origin(id)}" data-article-frame-page="3">`,
  )
  expect(article.match(/bf-s="ArticlePageFrames_article"/g)).toHaveLength(1)
  expect(article).not.toMatch(/<img|<iframe/)
})

test('F26-AC128: Given a published article under public slides, When its author opens them, by their address or as the version readers see, Then the article is the one readers get', async () => {
  const article = await section(await open())
  expect(article).toContain(' data-article-frame="')
  for (const url of [viewer, viewer + '?v=' + id])
    expect(await section(await open(url, owner))).toBe(article)
})

test('F26-AC117, F26-AC119, F26-AC124: Given a published article, When its author edits it and previews the edit, Then the original image remains without a frame', async () => {
  for (const preview of [false, true]) {
    const article = await section(await open(editor, owner, preview))
    expect(article).toContain(`src="/covers/${id}/3.jpg"`)
    expect(article).not.toMatch(/data-article-frame|ArticlePageFrames/)
  }
})

test('F26-AC115: Given a draft under public slides, When its author opens them, Then the original image is there without a frame', async () => {
  await keepArticle(db, {
    deckId: 'talk',
    body,
    status: 'draft',
    citations: [],
    now: 5,
  })
  const article = await section(await open(viewer, owner))
  expect(article).toContain(`src="/covers/${id}/3.jpg"`)
  expect(article).not.toMatch(/data-article-frame|ArticlePageFrames/)
})

test('F26-AC122, F50-AC235: Given only a different public deck, When a reader opens the article, Then the image links to its page without mounting frames', async () => {
  const other = await seedPublic(db, 'other', 2, 'Other')
  await keepArticle(db, {
    deckId: 'talk',
    body: TEST_ORIGIN + '/@owner/other/2',
    status: 'published',
    citations: [],
    now: 6,
  })
  const article = await section(await open())
  expect(article).toContain(`src="/covers/${other}/2.jpg"`)
  expect(article).toContain('href="/@owner/other/2"')
  expect(article).not.toMatch(/data-article-frame|ArticlePageFrames/)
})

test('F50-AC212, F26-AC123: Given a published version, When replaced and withdrawn, Then the reader receives no stale frame address', async () => {
  const setPublic = (version: string | null) =>
    drizzle(db)
      .update(decks)
      .set({ public_deployment_id: version })
      .where(eq(decks.id, 'talk'))
  expect(await section(await open())).toContain(origin(id))
  const next = await seedDeployment(db, 'talk')
  await setPublic(next)
  const article = await section(await open())
  expect(article).toContain(origin(next))
  expect(article).not.toContain(origin(id))
  await setPublic(null)
  const embeds = await resolveEmbeds(db, {
    pages: embeddedPages(body, TEST_ORIGIN),
    own: {
      audience: 'reader',
      handle: 'owner',
      slug: 'talk',
      readVersionId: next,
    },
    contentBase: new URL(env.CONTENT_ORIGIN),
  })
  const html = renderArticle(body, { origin: TEST_ORIGIN, embeds, lang: 'ja' })
  expect(html).toBe(
    `<p><a href="${body}" rel="noopener nofollow ugc">${body}</a></p>\n`,
  )
  const response = await open()
  expect(response.status).toBe(404)
  expect(await response.text()).not.toMatch(
    /data-article-frame|ArticlePageFrames/,
  )
})

test('F50-AC296: Given an article that is published or a draft, and may be translated or not, When it is drawn, Then only a published one that may be has its pages in the language of the reader', () => {
  const caps = { maxSentences: 9, maxSentenceChars: 99, maxTotalChars: 99 }
  // Its own words are in the language of the reader already.
  const html = '<p>Look at this</p>'
  const says = (...drawn: Parameters<typeof viewerArticleSection>) =>
    String(viewerArticleSection(...drawn)).includes(' data-translates-pages=""')
  expect(says({ status: 'published', html }, 'en', caps)).toBe(true)
  expect(says({ status: 'draft', html }, 'en', caps)).toBe(false)
  expect(says({ status: 'published', html }, 'en', null)).toBe(false)
})
