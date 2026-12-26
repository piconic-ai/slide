// HTTP and local D1 with a stand-in browser and model. No Chrome, AI or pixels are verified.
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { decks } from '../db/schema'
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
import { translatedImageShotKey } from './translated-image-shot'
import { setTranslationAllowed } from '../translations/author-setting-store'
import * as usage from '../translations/usage-store'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'
import * as store from './translated-image-shot-store'
import { jpeg, setup } from './test-translated-cover-cache'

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

afterEach(() => {
  vi.restoreAllMocks()
})

async function fixture() {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = { ...testEnv(platform.env) }
  const budget = vi.spyOn(store, 'hasShotBudget')
  const reserve = vi.spyOn(usage, 'reserveTranslation')
  const shot = await setup(id, TEST_ORIGIN, {
    now: () => Date.now(),
    miss: (request) => takeTranslatedCoverShot(env, request, () => {}),
    send: (request, context) => server.fetch(request, env, context),
  })
  const browser = Object.assign(env.BROWSER, shot.browser)
  env.AI = new Proxy(platform.env.AI, {
    get(target, key) {
      return key === 'run' ? shot.run : Reflect.get(target, key)
    },
  })
  env.TRANSLATION_LIMITS = shot.limits
  env.TRANSLATED_COVER_SHOT_RATE_LIMITER = { limit: shot.limit }
  return { ...shot, browser, budget, reserve }
}

async function missing(response: Response) {
  expect(response.status).toBe(404)
  expect(response.headers.get('Cache-Control')).toBe('no-cache')
  expect(await response.text()).toBe('')
}

test('F50-AC244: Given reader headers and a query, When a cover is requested, Then only the canonical GET reaches the cache', async () => {
  const { get, id, key, fetch } = await fixture()
  const headers = {
    Cookie: 'k=v',
    Range: 'bytes=1-2',
    'If-None-Match': '"old"',
    'X-Reader': 'private',
  }
  const response = await get(`en/${id}.jpg?q=1`, { headers })
  expect(await response.text()).toBe(jpeg)
  expect(fetch).toHaveBeenCalledOnce()
  const [[request]] = fetch.mock.calls
  expect(request.url).toBe(key.url)
  expect(request.method).toBe('GET')
  expect(Array.from(request.headers.keys())).toEqual([])
})

test('F50-AC244: Given a saved JPEG, When the UUID changes case, Then the same bytes return without another budget check or launch', async () => {
  using uuid = vi.spyOn(crypto, 'randomUUID')
  uuid.mockReturnValueOnce('abcdef01-2345-4678-9abc-def012345678')
  const { get, id, key, fetch, stored, browser, budget, limit, run, reserve } =
    await fixture()
  expect(await (await get()).text()).toBe(jpeg)
  const hit = await get(`en/${id.toUpperCase()}.jpg`)
  expect(hit.status).toBe(200)
  expect(await hit.text()).toBe(jpeg)
  expect(hit.headers.get('ETag')).toBe(key.etag)
  expect(hit.headers.get('Cache-Control')).toBe('no-cache')
  expect(hit.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin')
  expect(hit.headers.has('Cache-Tag')).toBe(false)
  expect(fetch.mock.calls.map(([r]) => r.url)).toEqual([key.url, key.url])
  const [image] = stored.values()
  expect(image.response.headers.get('Cache-Tag')).toBe('deployment-' + id)
  expect(image.response.headers.get('Cache-Control')).toBe(
    'public, max-age=31536000, immutable',
  )
  for (const spy of [budget, limit, run, reserve])
    expect(spy).toHaveBeenCalledOnce()
  expect(browser.opened).toBe(1)
})

test.each(['translation', 'capture'])(
  'F50-AC245: Given an old %s revision, When revalidated, Then the old image and validator miss',
  async (revision) => {
    const { get, target, stored, key } = await fixture()
    const old =
      revision === 'translation'
        ? await translatedImageShotKey(target, 'en', 'old')
        : await translatedImageShotKey(target, 'en', undefined, 'old')
    const response = new Response('old', {
      headers: { 'Content-Type': 'image/jpeg' },
    })
    stored.set(new URL(old.url).pathname, { response, until: Infinity })
    const headers = { 'If-None-Match': old.etag }
    const fresh = await get(undefined, { headers })
    expect(fresh.status).toBe(200)
    expect(await fresh.text()).toBe(jpeg)
    expect(fresh.headers.get('ETag')).toBe(key.etag)
  },
)

test('F50-AC246: Given a cold cover, When HEAD and matching validators arrive, Then neither cache nor limiter is called', async () => {
  const { get, key, fetch, limit, budget } = await fixture()
  expect((await get(undefined, { method: 'HEAD' })).status).toBe(200)
  const headers = { 'If-None-Match': key.etag }
  expect((await get(undefined, { headers })).status).toBe(304)
  expect(fetch).not.toHaveBeenCalled()
  expect(limit).not.toHaveBeenCalled()
  expect(budget).not.toHaveBeenCalled()
})

test('F50-AC239: Given a warm cover, When permission is revoked, Then GET, HEAD and revalidation return 404 before cache lookup', async () => {
  const { get, key, fetch } = await fixture()
  expect((await get()).status).toBe(200)
  await setTranslationAllowed(db, OWNER_ID, false, 2)
  await missing(await get())
  await missing(await get(undefined, { method: 'HEAD' }))
  const headers = { 'If-None-Match': key.etag }
  await missing(await get(undefined, { headers }))
  expect(fetch).toHaveBeenCalledOnce()
})

test.each([200, 500])(
  'F50-AC239: Given a capture returning %i, When publication stops, Then neither bytes nor a memo are stored',
  async (status) => {
    const { get, browser, stored } = await fixture()
    browser.shoot = async () => {
      await orm.update(decks).set({ public_deployment_id: null })
      return new Response(jpeg, { status })
    }
    await missing(await get())
    expect(browser.closed).toBe(1)
    expect(stored.size).toBe(0)
  },
)
