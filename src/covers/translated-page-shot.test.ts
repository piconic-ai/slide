// HTTP and local D1 with a stand-in browser and model. No Chrome, AI or pixels are verified.
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { decks, deployments } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  resetTables,
  seedPublic,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { jpeg, setup } from './test-translated-cover-cache'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'

const production = await resolvedWorker('production')
const platform = await getPlatformProxy<Env>({
  persist: false,
  assetsDirectory: ASSETS_DIRECTORY.production,
  worker: {
    ...production,
    env: {
      ...production.env,
      TRANSLATED_COVER_SHOTS: { type: 'text', value: 'on' },
      CONTENT_ORIGIN: { type: 'text', value: 'https://content.example' },
    },
  },
})
const db = platform.env.DB
const orm = drizzle(db)
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

/** Five pages of slides, of which the last one shows for any number beyond. */
const TOTAL = 5

async function slides() {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = { ...testEnv(platform.env) }
  const shot = await setup(id, TEST_ORIGIN, {
    now: () => Date.now(),
    miss: (request) => takeTranslatedCoverShot(env, request, () => {}),
    send: (request, context) => server.fetch(request, env, context),
  })
  shot.browser.evaluate = async (question) => {
    const { message, page: asked } = question as {
      message: { type: string; id: string }
      page: number
    }
    const { id: request, type } = message
    const page = Math.min(asked, TOTAL)
    const data =
      type === 'slide:text-request'
        ? { type: 'slide:text', page, id: request, texts: [`${page} 枚目`] }
        : type === 'slide:translation'
          ? { type: 'slide:translated', id: request }
          : { type: 'slide:page', page, total: TOTAL }
    return { origin: `https://d-${id}.content.example`, fromFrame: true, data }
  }
  const browser = Object.assign(env.BROWSER, shot.browser)
  env.AI = new Proxy(platform.env.AI, {
    get(target, key) {
      return key === 'run' ? shot.run : Reflect.get(target, key)
    },
  })
  env.TRANSLATION_LIMITS = shot.limits
  const pages = vi.fn(async () => ({ success: true }))
  env.TRANSLATED_COVER_SHOT_RATE_LIMITER = { limit: shot.limit }
  env.TRANSLATED_PAGE_SHOT_RATE_LIMITER = { limit: pages }
  const page = (n: number) => shot.get(`en/${id}/${n}.jpg`)
  return { ...shot, id, browser, page, pages }
}

test('F50-AC319, F50-AC244, F50-AC246: Given public slides, When their cover and two pages are asked for twice, Then each is taken once, kept apart, and counted with its own kind', async () => {
  const { id, get, page, pages, limit, browser } = await slides()
  const tags = new Set<string | null>()
  for (const ask of [() => get(), () => page(3), () => page(1)])
    for (const _again of [1, 2]) {
      const response = await ask()
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('image/jpeg')
      expect(await response.text()).toBe(jpeg)
      tags.add(response.headers.get('ETag'))
    }
  expect(tags.size).toBe(3)
  expect(browser).toMatchObject({ opened: 3, closed: 3 })
  expect(limit.mock.calls).toEqual([
    [{ key: `translated-cover-shots:${id}:en` }],
  ])
  const counted = [{ key: `translated-page-shots:${id}:en` }]
  expect(pages.mock.calls).toEqual([counted, counted])
})

test("F50-AC319, F50-AC249: Given slides whose cover is a picture of the author's own, When it and a page are asked for, Then only the page is taken", async () => {
  const { id, get, page, browser } = await slides()
  await orm
    .update(deployments)
    .set({ cover_path: 'cover.png' })
    .where(eq(deployments.id, id))
  expect((await get()).status).toBe(404)
  expect(browser.opened ?? 0).toBe(0)
  expect((await page(3)).status).toBe(200)
  expect(browser.opened).toBe(1)
})

test('F50-AC297: Given five pages, When the ninth is asked for twice, Then neither has a picture and the browser is opened once', async () => {
  const { page, browser, run } = await slides()
  for (const _again of [1, 2]) {
    const response = await page(9)
    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-cache')
    expect(await response.text()).toBe('')
  }
  expect(browser.opened).toBe(1)
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC246: Given that the allowance of pages is used up, When a page and the cover are asked for, Then the page is for later and the cover is taken', async () => {
  const { get, page, pages, browser } = await slides()
  pages.mockResolvedValue({ success: false })
  const later = await page(3)
  expect(later.status).toBe(503)
  expect(later.headers.get('Retry-After')).toBe('60')
  expect(browser.opened ?? 0).toBe(0)
  expect((await get()).status).toBe(200)
})

test.each([
  [
    'are withdrawn',
    () => orm.update(decks).set({ public_deployment_id: null }),
  ],
  [
    'are kept from translation by their author',
    () => setTranslationAllowed(db, OWNER_ID, false, 2),
  ],
])(
  'F50-AC319, F50-AC239: Given a page that was taken, When its slides %s, Then it is not there any more',
  async (_, stop) => {
    const { page, browser } = await slides()
    expect((await page(3)).status).toBe(200)
    await stop()
    expect((await page(3)).status).toBe(404)
    expect((await page(2)).status).toBe(404)
    expect(browser.opened).toBe(1)
  },
)
