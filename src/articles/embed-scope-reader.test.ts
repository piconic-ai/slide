import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { deploymentOrigin } from '../preview/origin'
import { renameHandle } from '../handles/store'
import {
  OWNER_ID,
  resetTables,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { handleSchema } from '../share/handle'
import { getPlatformProxy } from '../test-platform'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const viewer = '/@owner/talk'

let owner = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  owner = await signIn(env)
})
afterAll(() => platform.dispose())

async function publish(pages: number[]) {
  const id = await seedPublic(db, 'talk', 2, 'Talk')
  await keepArticle(db, {
    deckId: 'talk',
    body: pages.map((n) => `${TEST_ORIGIN}${viewer}/${n}`).join('\n\n'),
    status: 'published',
    citations: [],
    now: 5,
  })
  return id
}

async function openArticle(path: string, cookie = '') {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, {
      headers: { Cookie: cookie, 'Accept-Language': 'ja' },
    }),
    env,
  )
  expect(response.status).toBe(200)
  const html = await response.text()
  const article = /<section class="viewer-article"[\s\S]*?<\/section>/.exec(
    html,
  )
  expect(article).not.toBeNull()
  return article?.[0] ?? ''
}

test("F26-AC122 F26-AC123: Given an article that names its own pages by a former handle, When a reader opens it after the author's handle changed, Then the own pages still show for readers", async () => {
  const pages = [2, 3]
  const id = await publish(pages)
  const result = await renameHandle(db, {
    owner: { kind: 'person', id: OWNER_ID },
    to: handleSchema.parse('owner-new'),
    now: 1000,
  })
  expect(result).toBe('renamed')
  const article = await openArticle('/@owner-new/talk')
  for (const n of pages) {
    expect(article).toContain(`data-article-jump="${n}"`)
    expect(article).toContain(
      `data-article-frame="${deploymentOrigin(new URL(env.CONTENT_ORIGIN), id)}" data-article-frame-page="${n}"`,
    )
  }
})

test('F26-AC122: Given 21 or more distinct own pages in a public article, When a reader opens it, Then every page shows', async () => {
  const pages = Array.from({ length: 21 }, (_, index) => index + 1)
  const id = await publish(pages)
  const article = await openArticle(viewer)
  expect(article.match(/data-article-jump="\d+"/g)).toEqual(
    pages.map((n) => `data-article-jump="${n}"`),
  )
  for (const n of pages)
    expect(article).toContain(
      `data-article-frame="${deploymentOrigin(new URL(env.CONTENT_ORIGIN), id)}" data-article-frame-page="${n}"`,
    )
})

test("F26-AC119: Given a published article, When its author opens it with a version that is not the public one, Then the author's preview image is still shown", async () => {
  const published = await publish([3])
  const preview = await seedDeployment(db, 'talk')
  const article = await openArticle(`${viewer}?v=${preview}`, owner)
  expect(article).toContain(`<img data-cover src="/covers/${preview}/3.jpg"`)
  expect(article).not.toContain(published)
})
