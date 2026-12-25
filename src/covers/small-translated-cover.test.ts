import { routeOf } from '@/zero/shared'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { CachedEntrypoints } from '../app/cached-entrypoints'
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
import { setTranslationAllowed } from '../translations/author-setting-store'
import { takeSmallCover } from './small-cover-routes'
import { pictureIn, slidePicture } from './test-slide-picture'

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
const { IMAGES } = platform.env
const env = {
  ...testEnv(platform.env),
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 1000,
    authorMonthlyBudgetUnits: 1000,
    unitsPerMillionChars: 1_000_000,
    authorWindowSeconds: 3600,
    authorPagesPerWindow: 100,
    maxSentences: 5,
    maxSentenceChars: 20,
    maxTotalChars: 40,
  },
} as unknown as Env
let slide: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  await applyMigrations(db)
  slide = await slidePicture(IMAGES)
})
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

/** The service with a stand-in for the cache of translated covers. */
function serviceWith(answer: () => Response, images: Env['IMAGES'] = IMAGES) {
  const translated = vi.fn(async (_request: Request) => answer())
  const entries: CachedEntrypoints = {
    TranslatedCoverShots: { fetch: translated },
    SmallCovers: {
      fetch: (request) =>
        takeSmallCover({ ...env, IMAGES: images }, entries, request, () => {}),
    },
  }
  const context = {
    exports: entries,
    waitUntil() {},
    passThroughOnException() {},
  } as unknown as ExecutionContext
  const get = (path: string, init?: RequestInit) =>
    server.fetch(new Request(TEST_ORIGIN + path, init), env, context)
  return { get, translated, entries }
}
const small = (id: string, width = '480') =>
  routeOf('GET /covers/small/:width/:language/:file', {
    params: { width, language: 'en', file: `${id}.webp` },
  })
const whole = (id: string) =>
  routeOf('GET /covers/en/:rest', { params: { rest: `${id}.jpg` } })
const picture = () =>
  new Response(slide, { headers: { 'Content-Type': 'image/jpeg' } })

test('F44-AC52: Given a slide with a translated cover, When the small one is asked for, Then it comes as a WebP of that width, and 304 answers a reader who holds it', async () => {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const { get, translated } = serviceWith(picture)

  const response = await get(small(id))

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/webp')
  expect(response.headers.get('Cache-Control')).toBe('no-cache')
  const etag = response.headers.get('ETag')!
  expect(await pictureIn(IMAGES, response)).toEqual(['image/webp', 480, 270])
  translated.mockClear()
  const again = { headers: { 'If-None-Match': etag } }
  expect((await get(small(id), again)).status).toBe(304)
  expect(translated).not.toHaveBeenCalled()
  expect((await get(small(id, '960'), again)).status).toBe(200)
})

test('F44-AC54: Given a translated cover that cannot be made small, When it is asked for, Then the whole one comes', async () => {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { get } = serviceWith(picture, {
    input: () => {
      throw new Error('9422')
    },
  } as unknown as Env['IMAGES'])

  const response = await get(small(id))

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(slide)
})

test('F44-AC54: Given the making of small covers is broken, When a translated one is asked for, Then the whole one comes', async () => {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const { get, entries } = serviceWith(picture)
  entries.SmallCovers = { fetch: () => Promise.reject(new Error('gone')) }

  const response = await get(small(id))

  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
})

test.each([
  [
    'is not taken yet',
    () =>
      new Response(null, {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' },
      }),
  ],
  [
    'is told of in words',
    () =>
      new Response('{"kind":"?"}', {
        headers: { 'Content-Type': 'application/json' },
      }),
  ],
  ['is not there', () => new Response(null, { status: 404 })],
  [
    'cannot be asked for',
    () => {
      throw new Error('gone')
    },
  ],
])(
  'Given a translated cover that %s, When the small one is asked for, Then the answer is that of the whole one',
  async (_name, answer) => {
    const id = await seedPublic(db, 'talk', 1, 'Talk')
    const { get, translated } = serviceWith(answer)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const said = async (path: string) => {
      const response = await get(path)
      const { status, headers } = response
      return [status, headers.get('Retry-After'), headers.get('Cache-Control')]
    }

    expect(await said(small(id))).toEqual(await said(whole(id)))
    translated.mockClear()
    expect((await said(small(id)))[0]).not.toBe(200)
    // Asking spends an allowance, so it is asked once.
    expect(translated).toHaveBeenCalledOnce()
  },
)

test.each(['%65n', 'EN', 'en-US', 'fr'])(
  'F50-AC247: Given the language spelled %s, When a small translated cover is asked for, Then it is not found and nothing is asked for',
  async (language) => {
    const id = await seedPublic(db, 'talk', 1, 'Talk')
    const { get, translated } = serviceWith(picture)
    const path = small(id).replace('/en/', `/${language}/`)

    expect((await get(path)).status).toBe(404)
    expect(translated).not.toHaveBeenCalled()
  },
)

test('F44-AC55: Given a path that names none, slides that are stopped, or an author who allows no translation, When the small translated cover is asked for, Then it is not found and nothing is asked for', async () => {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const { get, translated } = serviceWith(picture)

  expect((await get('/covers/small/481/en/' + id + '.webp')).status).toBe(404)
  expect((await get('/covers/small/480/en/talk.webp')).status).toBe(404)
  await setTranslationAllowed(db, OWNER_ID, false, 2)
  expect((await get(small(id))).status).toBe(404)
  await setTranslationAllowed(db, OWNER_ID, true, 3)
  const etag = (await get(small(id))).headers.get('ETag')!
  translated.mockClear()
  await drizzle(db).update(decks).set({ public_deployment_id: null })
  for (const init of [
    {},
    { method: 'HEAD' },
    { headers: { 'If-None-Match': etag } },
  ])
    expect((await get(small(id), init)).status).toBe(404)
  expect(translated).not.toHaveBeenCalled()
})
