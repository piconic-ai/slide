import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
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
import { setTranslationAllowed } from '../translations/author-setting-store'
import { modelLines, readModelInput } from '../translations/test-model'
import { jpeg, setup } from './test-translated-cover-cache'
import { translatedImageShotKey } from './translated-image-shot'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'

const platform = await getPlatformProxy<Env>()
const db = platform.env.DB
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

async function fixture(text = 'Body') {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = testEnv(platform.env)
  Object.assign(env, {
    TRANSLATED_COVER_SHOTS: 'on',
    CONTENT_ORIGIN: 'https://content.example',
  })
  const ports = {
    now: Date.now,
    miss: (request: Request) => takeTranslatedCoverShot(env, request, () => {}),
    send: (request: Request, ctx: ExecutionContext) =>
      server.fetch(request, env, ctx),
  }
  const shot = await setup(id, TEST_ORIGIN, ports, text)
  const browser = Object.assign(env.BROWSER, shot.browser, { opened: 0 })
  const pageLimit = vi.fn(async () => ({ success: true }))
  env.PAGE_SHOT_RATE_LIMITER = { limit: pageLimit }
  env.TRANSLATED_COVER_SHOT_RATE_LIMITER = { limit: shot.limit }
  env.TRANSLATION_LIMITS = shot.limits
  env.AI = new Proxy(platform.env.AI, {
    get: (obj, key) => (key === 'run' ? shot.run : Reflect.get(obj, key)),
  })
  if (text === 'Body') {
    shot.run.mockImplementation(async (_, { messages }) => {
      const { pages } = readModelInput(messages)
      const content = modelLines(pages, 'en', () => '本文')
      return { choices: [{ message: { content } }] }
    })
  }
  return { ...shot, env, browser, pageLimit }
}

test.each([
  ['Body', 'en', 'ja'],
  ['本文', 'ja', 'en'],
])(
  'F50-AC244 F50-AC250: Given %s, When the %s exclusion and %s JPEG are requested twice, Then each is reused without another launch',
  async (text, same, other) => {
    const { get, id, browser, run, limit, stored } = await fixture(text)
    for (let round = 0; round < 2; round++) {
      const skipped = await get(`${same}/${id}.jpg`)
      expect(skipped.status).toBe(204)
      expect(await skipped.text()).toBe('')
      const image = await get(`${other}/${id}.jpg`)
      expect(image.status).toBe(200)
      expect(await image.text()).toBe(jpeg)
      expect(browser.opened).toBe(2)
      expect(stored.size).toBe(2)
      expect(limit).toHaveBeenCalledTimes(2)
      expect(run).toHaveBeenCalledOnce()
    }
  },
)

test('F50-AC247: Given invalid or escaped translated paths, When requested, Then 404 precedes capture and translation', async () => {
  const { id, get, browser, run, fetch, limit } = await fixture()
  for (const path of [
    ...['fr', 'JA', 'EN', 'en-US', '%65n', '%6Aa'].map(
      (lang) => `${lang}/${id}.jpg`,
    ),
    'ja/bad.jpg',
    `ja//${id}.jpg`,
    `ja/${id}.jpg/`,
    `ja/${id}%2ejpg`,
    ...['0', '01', '201', '%31'].map((n) => `ja/${id}/${n}.jpg`),
  ])
    expect((await get(path)).status, path).toBe(404)
  expect(fetch).not.toHaveBeenCalled()
  expect(limit).not.toHaveBeenCalled()
  expect(browser.opened).toBe(0)
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC240, F50-AC296: Given a page in Japanese, When it is asked for in both languages and as it is, Then only English has a picture of its own', async () => {
  const { id, get, pageLimit } = await fixture('本文')
  expect((await get(`ja/${id}/1.jpg`)).status).toBe(204)
  const english = await get(`en/${id}/1.jpg`)
  const original = await get(`${id}/1.jpg`)
  for (const image of [english, original]) {
    expect(image.status).toBe(200)
    expect(await image.text()).toBe(jpeg)
  }
  expect(english.headers.get('ETag')).not.toBe(original.headers.get('ETag'))
  // The allowance for pages as they are is not used for another language.
  expect(pageLimit).toHaveBeenCalledOnce()
})

test('F50-AC244 F50-AC245: Given old Japanese and current English validators, When revalidating a Japanese cover, Then both return the current JPEG', async () => {
  const { get, id, target, key } = await fixture()
  const old = await translatedImageShotKey(target, 'ja', undefined, 'e1')
  const current = await translatedImageShotKey(target, 'ja')
  for (const validator of [old.etag, key.etag]) {
    const image = await get(`ja/${id}.jpg`, {
      headers: { 'If-None-Match': validator },
    })
    expect(image.status).toBe(200)
    expect(image.headers.get('ETag')).toBe(current.etag)
    expect(await image.text()).toBe(jpeg)
  }
  const headers = { 'If-None-Match': current.etag }
  expect((await get(`ja/${id}.jpg`, { headers })).status).toBe(304)
})

test.each([
  ['ja', 'en', 'Body'],
  ['en', 'ja', '本文'],
] as const)(
  'F50-AC239 F50-AC246: Given a %s path with %s hints and %s, When fetched then revoked, Then the path selects the translation and allowance and revocation blocks revalidation',
  async (language, hint, text) => {
    const { get, id, target, fetch, run, limit, browser } = await fixture(text)
    const key = await translatedImageShotKey(target, language)
    const path = `${language}/${id.toUpperCase()}.jpg`
    const image = await get(`${path}?lang=${hint}&target=${hint}`, {
      headers: { Cookie: `language=${hint}`, 'Accept-Language': hint },
    })
    expect(image.status).toBe(200)
    expect(image.headers.get('ETag')).toBe(key.etag)
    expect(fetch.mock.calls[0][0].url).toBe(key.url)
    const { messages } = run.mock.calls[0][1]
    expect(readModelInput(messages).target).toBe(language)
    expect(limit).toHaveBeenCalledWith({
      key: `translated-cover-shots:${id}:${language}`,
    })
    await setTranslationAllowed(db, OWNER_ID, false, 2)
    const headers = { 'If-None-Match': key.etag }
    for (const init of [{}, { method: 'HEAD' }, { headers }])
      expect((await get(path, init)).status).toBe(404)
    expect(fetch).toHaveBeenCalledOnce()
    expect(browser.opened).toBe(1)
    expect(run).toHaveBeenCalledOnce()
  },
)

test('F50-AC239: Given a disabled flag or unpublished deck, When requesting a Japanese cover, Then no request reaches the cache', async () => {
  const { env, id, get, fetch } = await fixture()
  const path = `ja/${id}.jpg`
  const denied = async () => {
    const headers = { 'If-None-Match': '*' }
    for (const init of [{}, { method: 'HEAD' }, { headers }])
      expect((await get(path, init)).status).toBe(404)
  }
  for (const flag of ['', 'ON']) {
    Reflect.set(env, 'TRANSLATED_COVER_SHOTS', flag)
    await denied()
  }
  Reflect.deleteProperty(env, 'TRANSLATED_COVER_SHOTS')
  await denied()
  Reflect.set(env, 'TRANSLATED_COVER_SHOTS', 'on')
  await drizzle(db).update(decks).set({ public_deployment_id: null })
  await denied()
  expect(fetch).not.toHaveBeenCalled()
})
