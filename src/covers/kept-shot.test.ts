// HTTP, local D1 and local R2 with a stand-in browser and model. No Chrome, AI or pixels are verified.
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { decks, translatedShotLeftovers, translatedShots } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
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

/** Slides with these words on every page. Each picture taken of them is another one. */
async function slides(words = '本文') {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = { ...testEnv(platform.env) }
  const shot = await setup(id, TEST_ORIGIN, {
    now: () => Date.now(),
    miss: (request) => takeTranslatedCoverShot(env, request, () => {}),
    send: (request, context) => server.fetch(request, env, context),
  })
  let taken = 0
  shot.browser.shoot = () => new Response(jpeg + ++taken)
  shot.browser.evaluate = async (question) => {
    const { message, page } = question as {
      message: { type: string; id: string }
      page: number
    }
    const { id: request, type } = message
    const texts = words ? [words] : []
    const data =
      type === 'slide:text-request'
        ? { type: 'slide:text', page, id: request, texts }
        : type === 'slide:translation'
          ? { type: 'slide:translated', id: request }
          : { type: 'slide:page', page, total: 5 }
    return { origin: `https://d-${id}.content.example`, fromFrame: true, data }
  }
  const browser = Object.assign(env.BROWSER, shot.browser, { opened: 0 })
  env.AI = new Proxy(platform.env.AI, {
    get(target, key) {
      return key === 'run' ? shot.run : Reflect.get(target, key)
    },
  })
  env.TRANSLATION_LIMITS = shot.limits
  env.TRANSLATED_COVER_SHOT_RATE_LIMITER = { limit: shot.limit }
  /** Asks as if nobody had looked at it for a while. */
  const later = async (path = `en/${id}.jpg`) => {
    shot.stored.clear()
    const response = await shot.get(path)
    return { status: response.status, body: await response.text() }
  }
  return { ...shot, id, env, browser, later }
}

test('F50-AC298: Given a cover and a page that were taken once, When they are asked for with nothing in the cache, Then the same pictures come without a browser, a translation or an allowance', async () => {
  const { id, later, browser, run, limit } = await slides()
  const page = `en/${id}/3.jpg`
  const first = [await later(), await later(page)]
  expect(first.map(({ status }) => status)).toEqual([200, 200])
  expect(new Set(first.map(({ body }) => body)).size).toBe(2)
  const spent = [browser.opened, run.mock.calls.length, limit.mock.calls.length]
  expect(spent).toEqual([2, 1, 1])
  expect([await later(), await later(page)]).toEqual(first)
  expect([
    browser.opened,
    run.mock.calls.length,
    limit.mock.calls.length,
  ]).toEqual(spent)
})

test('F50-AC298: Given slides in the language of the reader, When their cover is asked for twice with nothing in the cache, Then neither has a picture, and the browser is started once', async () => {
  const { later, browser } = await slides('Words')
  for (const _again of [1, 2])
    expect(await later()).toEqual({ status: 204, body: '' })
  expect(browser.opened).toBe(1)
})

test('F50-AC298: Given slides whose words could not be read, When their cover is asked for on another day, Then it is tried again', async () => {
  const { later, browser } = await slides('')
  for (const _again of [1, 2]) expect((await later()).status).toBe(204)
  expect(browser.opened).toBe(2)
  expect(await orm.$count(translatedShots)).toBe(0)
})

test('F50-AC298, F50-AC239: Given a kept cover, When its file cannot be read, and when the slides are withdrawn while it is, Then another is taken, and none is shown', async () => {
  const { env, later, browser } = await slides()
  const { body } = await later()
  const bucket = env.UPLOADS
  const read = vi.fn((key: string) => bucket.get(key))
  const put = bucket.put.bind(bucket)
  env.UPLOADS = { get: read, put } as unknown as R2Bucket
  read.mockRejectedValueOnce(new Error('R2'))
  const renewed = await later()
  expect(renewed.status).toBe(200)
  expect(renewed.body).not.toBe(body)
  expect(browser.opened).toBe(2)
  read.mockImplementationOnce(async (key: string) => {
    await orm.update(decks).set({ public_deployment_id: null })
    return bucket.get(key)
  })
  expect(await later()).toEqual({ status: 404, body: '' })
  expect(browser.opened).toBe(2)
})

test.each([
  ['was taken with words of an earlier model', { tag: 'earlier' }],
  [
    'says what only a later version of the service knows',
    { outcome: 'unheard-of', object_key: null },
  ],
  ['has lost its file', null],
] as const)(
  'F50-AC298, F50-AC245: Given a kept cover that %s, When it is asked for, Then another is taken and kept in its place',
  async (_, row) => {
    const { later, browser } = await slides()
    const { body } = await later()
    const [{ object_key: old }] = await orm.select().from(translatedShots)
    if (row) await orm.update(translatedShots).set(row)
    else await platform.env.UPLOADS.delete(old!)
    const renewed = await later()
    expect(renewed.status).toBe(200)
    expect(renewed.body).not.toBe(body)
    expect(await later()).toEqual(renewed)
    expect(browser.opened).toBe(2)
    expect(await orm.$count(translatedShots)).toBe(1)
    const leftovers = await orm.select().from(translatedShotLeftovers)
    expect(leftovers.map(({ object_key }) => object_key)).toEqual([old])
  },
)

test.each([
  [
    'names a file that an author uploaded',
    async () => {
      const file = 'uploads/somebody/index.html'
      await platform.env.UPLOADS.put(file, 'secret'.padEnd(9000))
      await orm.update(translatedShots).set({ object_key: file })
    },
  ],
  [
    'has nothing in its file',
    async () => {
      const [{ object_key }] = await orm.select().from(translatedShots)
      await platform.env.UPLOADS.put(object_key!, '')
    },
  ],
])(
  'F50-AC298: Given a kept cover that %s, When it is asked for, Then that is not shown, and another is taken',
  async (_, spoil) => {
    const { later, browser } = await slides()
    const { body } = await later()
    await spoil()
    const renewed = await later()
    expect(renewed.status).toBe(200)
    expect(renewed.body).toMatch(/^English/)
    expect(renewed.body).not.toBe(body)
    expect(await later()).toEqual(renewed)
    expect(browser.opened).toBe(2)
  },
)
