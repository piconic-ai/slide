import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { decks, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { deploymentOrigin } from '../preview/origin'
import { applyOperatorCommand } from '../publication/takedown-store'
import {
  INVITED_ID,
  OWNER_ID,
  resetTables,
  seedDeck,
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

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const orm = drizzle(db)
const contentBase = new URL('https://content.example')
const viewer = '/@owner/talk'
const editor = '/my/slides/talk/article'
const pageUrl = TEST_ORIGIN + viewer + '/3'
const title = 'Private talk title'

let owner = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  owner = await signIn(env)
})
afterAll(() => platform.dispose())

const write = (body: string, status: 'draft' | 'published') =>
  keepArticle(db, { deckId: 'talk', body, status, citations: [], now: 5 })

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      headers: { Cookie: cookie, 'Accept-Language': 'ja' },
    }),
    env,
  )

const section = async (response: Response) => {
  expect(response.status).toBe(200)
  const html = await response.text()
  const article = /<section class="viewer-article"[\s\S]*?<\/section>/.exec(
    html,
  )
  expect(article).not.toBeNull()
  return article?.[0] ?? ''
}

const resolve = (id: string | null, body = pageUrl) =>
  resolveEmbeds(db, {
    pages: embeddedPages(body, TEST_ORIGIN),
    own: {
      audience: 'reader',
      handle: 'owner',
      slug: 'talk',
      readVersionId: id,
    },
    contentBase,
  })

// A withdrawal can happen after the viewer has already read the version.
async function expectLinkOnly(id: string | null) {
  const embeds = await resolve(id)
  expect(embeds.size).toBe(0)
  const html = renderArticle(pageUrl, {
    origin: TEST_ORIGIN,
    embeds,
    lang: 'ja',
  })
  expect(html).toBe(
    `<p><a href="${pageUrl}" rel="noopener nofollow ugc">${pageUrl}</a></p>\n`,
  )
}

test('F26-AC122, F50-AC212: Given a public page, When its version changes, Then readers see the new frame and a stale version gives only a link', async () => {
  const first = await seedPublic(db, 'talk', 1, title)
  await write(pageUrl, 'published')
  expect(await section(await open(viewer))).toContain(
    `data-article-frame="${deploymentOrigin(new URL(env.CONTENT_ORIGIN), first)}"`,
  )
  expect((await resolve(first.toUpperCase())).get('owner/talk/3')).toEqual({
    kind: 'own-frame',
    frameOrigin: `https://d-${first}.content.example`,
  })
  await expectLinkOnly(null)
  const next = await seedDeployment(db, 'talk')
  await expectLinkOnly(next)
  await orm
    .update(decks)
    .set({ public_deployment_id: next })
    .where(eq(decks.id, 'talk'))
  await expectLinkOnly(first)
  const article = await section(await open(viewer))
  expect(article).toContain(
    `data-article-frame="${deploymentOrigin(new URL(env.CONTENT_ORIGIN), next)}"`,
  )
  expect(article).not.toContain(first)
})

test.each(['withdrawn', 'paused', 'hidden', 'suspended'])(
  'F26-AC123, F50-AC212: Given a published article, When its deck or owner becomes %s, Then only the link survives in the article and the viewer reveals no title or version',
  async (state) => {
    const id = await seedPublic(db, 'talk', 1, title)
    await write(pageUrl, 'published')
    expect((await resolve(id)).size).toBe(1)
    if (state === 'hidden') {
      await applyOperatorCommand(db, {
        deckId: 'talk',
        command: { kind: 'hide', reason: 'spam', operator: 'op' },
        now: 6,
      })
    } else if (state === 'suspended') {
      await orm.insert(suspensions).values({
        user_id: OWNER_ID,
        reason: 'spam',
        suspended_at: 6,
        suspended_by: 'op',
      })
    } else {
      await orm
        .update(decks)
        .set({
          public_deployment_id: null,
          paused_at: state === 'paused' ? 6 : null,
          resume_deployment_id: state === 'paused' ? id : null,
        })
        .where(eq(decks.id, 'talk'))
    }
    await expectLinkOnly(id)
    const response = await open(viewer)
    expect(response.status).toBe(404)
    const html = await response.text()
    expect(html).not.toContain(title)
    expect(html).not.toContain(id)
    expect(html).not.toContain('data-viewer-article')
  },
)

test('F26-AC122, F26-AC123: Given another author with the same slug and a missing slug, When readers open the article, Then only the own page jumps and the missing page stays a link', async () => {
  await seedPublic(db, 'talk', 1, title)
  await signIn(env, 'alice', { id: INVITED_ID, name: 'Alice' })
  const other = await seedPublic(db, 'another', 2, title, INVITED_ID, 'talk')
  const missing = TEST_ORIGIN + '/@owner/missing/5'
  const body = [pageUrl, TEST_ORIGIN + '/@alice/talk/4', missing].join('\n\n')
  await write(body, 'published')
  const article = await section(await open(viewer))
  expect(article.match(/data-article-jump="\d+"/g)).toEqual([
    'data-article-jump="3"',
  ])
  expect(article).toContain('href="/@alice/talk/4"')
  expect(article).toContain(`src="/covers/${other}/4.jpg"`)
  expect(article).toContain(`Aliceさんの『${title}』4 ページ`)
  expect(article).toContain(`<a href="${missing}"`)
  await expectLinkOnly(other)
})

test.each([20, 21])(
  'F26-AC124, F26-AC123: Given %i own pages before publication, When the author opens the draft, editor and viewer preview, Then each shows all original images while readers get only links',
  async (count) => {
    await seedDeck(db, 'talk')
    const id = await seedDeployment(db, 'talk')
    const pages = Array.from({ length: count }, (_, index) => index + 1)
    const body = pages.map((n) => `${TEST_ORIGIN}${viewer}/${n}`).join('\n\n')
    await write(body, 'draft')
    expect((await resolve(id, body)).size).toBe(0)
    const draft = await open(`${viewer}?v=${id}`, owner)
    const pane = await open(editor, owner)
    const preview = await server.fetch(
      new Request(TEST_ORIGIN + editor, {
        method: 'POST',
        headers: {
          Cookie: owner,
          Origin: TEST_ORIGIN,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ action: 'preview', body }).toString(),
      }),
      env,
    )
    for (const response of [draft, pane, preview]) {
      const article = await section(response)
      expect(article.match(/<img data-cover/g)).toHaveLength(count)
      for (const n of pages)
        expect(article).toContain(`src="/covers/${id}/${n}.jpg"`)
    }
  },
)
