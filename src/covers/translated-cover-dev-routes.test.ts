import { afterEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { seedPublic, testEnv } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { withLocalCoverCache } from './translated-cover-dev-routes'
import {
  translatedImageShotMemo,
  readTranslatedImageShotMemo,
} from './translated-image-shot'
import * as store from './translated-image-shot-store'
import { shotHeaders } from './shot'
import { jpeg, setup } from './test-translated-cover-cache'

const local = 'http://localhost:8787'
const url = 'https://cover-shots.internal/en/cover/test/'
const image = () => new Response('stored', { headers: shotHeaders('test') })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function localCache(): Pick<Cache, 'match' | 'put'> {
  const stored = new Map<string, Response>()
  return {
    match: async (key) => stored.get(String(key))?.clone(),
    async put(key, response) {
      if (response.status === 503) throw new Error('Uncacheable status')
      stored.set(String(key), response)
    },
  }
}

function fixture(origin = local) {
  const cache = localCache()
  const put = vi.spyOn(cache, 'put')
  const open = vi.fn(async () => cache)
  vi.stubGlobal('caches', { open })
  const miss = vi.fn(async () => image())
  const get = () => withLocalCoverCache(origin, url, 'en', miss)
  return { cache, put, open, miss, get }
}

test.each([local, 'http://127.0.0.1:8787', 'http://[::1]:8787'])(
  'F50-AC244: Given a loopback origin, When a cover is fetched twice, Then local storage avoids a second miss (%s)',
  async (origin) => {
    const { get, miss, put, open } = fixture(origin)
    expect(await (await get()).text()).toBe('stored')
    expect(open).toHaveBeenCalledWith('translated-cover-shots-dev')
    expect(put).toHaveBeenCalledWith(url, expect.any(Response))
    expect(await (await get()).text()).toBe('stored')
    expect(miss).toHaveBeenCalledOnce()
    expect(put).toHaveBeenCalledOnce()
  },
)

test.each([
  ['https://localhost.example.com', 'suffix'],
  ['https://slide.community', 'production'],
  ['not a url', 'invalid'],
  ['http://d-x.localhost:8787', 'subdomain'],
  ['', 'empty'],
])(
  'F50-AC244: Given %s, When the cover is fetched, Then local storage stays closed (%s)',
  async (origin) => {
    const { get, miss, open } = fixture(origin)
    await get()
    await get()
    expect(miss).toHaveBeenCalledTimes(2)
    expect(open).not.toHaveBeenCalled()
  },
)

const exclusion = { kind: 'not-needed', reason: 'no-text' } as const
test('F50-AC250: Given a loopback exclusion, When fetched again, Then a stored decision avoids a second miss', async () => {
  const { get, miss } = fixture()
  const memo = translatedImageShotMemo(exclusion, Date.now(), 'test', 'en')
  miss.mockResolvedValueOnce(new Response(memo.body, memo))
  expect(await (await get()).text()).toBe(memo.body)
  expect(await (await get()).text()).toBe(memo.body)
  expect(miss).toHaveBeenCalledOnce()
})

test('F50-AC243: Given a local cache rejecting 503, When a failure is read, Then only a transient error has a stored countdown', async () => {
  const { get, miss, cache } = fixture()
  const start = Date.now()
  vi.setSystemTime(start)
  const failure = { kind: 'unavailable', reason: 'failed' } as const
  const memo = translatedImageShotMemo(failure, start, 'test', 'en')
  miss.mockResolvedValueOnce(new Response(memo.body, memo))
  expect((await get()).status).toBe(503)
  const copy = await cache.match(url)
  expect(copy?.status).toBe(200)
  expect(copy?.headers.get('Cache-Control')).toBe('public, max-age=60')
  expect(copy?.headers.get('Cache-Tag')).toBe('deployment-test')
  expect(await copy?.text()).toBe(memo.body)
  vi.setSystemTime(start + 59_000)
  const hit = await get()
  expect(hit.status).toBe(503)
  expect(
    readTranslatedImageShotMemo(await hit.text(), Date.now(), 'en'),
  ).toMatchObject({
    reader: { headers: { 'Retry-After': '1' } },
  })
  expect(miss).toHaveBeenCalledOnce()
  vi.setSystemTime(start + 60_000)
  expect((await get()).status).toBe(200)
  expect(miss).toHaveBeenCalledTimes(2)
})

test('Given unusable records, When read on loopback, Then each causes a miss', async () => {
  const savedMs = Date.now()
  vi.setSystemTime(savedMs)
  const { cache, get, miss } = fixture()
  const { headers } = translatedImageShotMemo(exclusion, savedMs, 'test', 'en')
  for (const record of [
    new Response('{', { headers }),
    Response.json({ language: 'en', value: exclusion, savedMs: savedMs + 1 }),
    Response.json({
      language: 'en',
      value: { kind: 'total', total: 1 },
      savedMs,
    }),
    new Response('unknown'),
  ]) {
    await cache.put(url, record)
    expect(await (await get()).text()).toBe('stored')
  }
  expect(miss).toHaveBeenCalledTimes(4)
})

test('F50-AC258: Given a refusal or a missing page, When a cover is fetched on loopback, Then nothing is stored', async () => {
  const { get, miss, put } = fixture()
  const headers = { 'Cache-Control': 'no-store' }
  const rate = { ...headers, 'Retry-After': '60' }
  for (const response of [
    new Response(null, { status: 503, headers }),
    new Response(null, { status: 503, headers: rate }),
    new Response(null, { status: 404, headers }),
    new Response(null, { headers: shotHeaders('test') }),
    new Response('private', { headers }),
  ]) {
    miss.mockResolvedValueOnce(response)
    expect(await get()).toBe(response)
  }
  expect(put).not.toHaveBeenCalled()
})

test.each(['open', 'put'] as const)(
  'F50-AC258: Given a failed cache %s, When fetched, Then the single miss response survives',
  async (operation) => {
    const { get, miss, open, put } = fixture()
    const response = image()
    miss.mockResolvedValueOnce(response)
    const operationSpy = operation === 'open' ? open : put
    operationSpy.mockRejectedValueOnce(new Error('Cache unavailable'))
    expect(await get()).toBe(response)
    expect(operationSpy).toHaveBeenCalledOnce()
    expect(miss).toHaveBeenCalledOnce()
  },
)

test('F50-AC244: Given a stored cover on a loopback origin, When the English cover is requested, Then it is served without a budget check, allowance or launch', async ({
  onTestFinished,
}) => {
  const platform = await getPlatformProxy<Env>()
  onTestFinished(() => platform.dispose())
  const env = { ...testEnv(platform.env) }
  await applyMigrations(env.DB)
  const id = await seedPublic(env.DB, 'talk', 1, 'Talk')
  const shot = await setup(id, local, {
    now: Date.now,
    miss: vi.fn(),
    // Omit ctx.exports so only the local cache can supply a hit.
    send: (request) => server.fetch(request, env),
  })
  const browser = Object.assign(env.BROWSER, shot.browser, { opened: 0 })
  Object.assign(env, {
    PUBLIC_ORIGIN: local,
    CONTENT_ORIGIN: 'https://content.example',
    TRANSLATED_COVER_SHOTS: 'on',
    TRANSLATED_COVER_SHOT_RATE_LIMITER: { limit: shot.limit },
    TRANSLATION_LIMITS: shot.limits,
    AI: { run: shot.run },
  })
  const { cache, open } = fixture()
  const budget = vi.spyOn(store, 'hasShotBudget')
  await cache.put(shot.key.url, image())
  expect(await (await shot.get()).text()).toBe('stored')
  expect(open).toHaveBeenCalledWith('translated-cover-shots-dev')
  expect(budget).not.toHaveBeenCalled()
  expect(shot.limit).not.toHaveBeenCalled()
  expect(browser.opened).toBe(0)

  open.mockClear()
  Object.assign(env, { PUBLIC_ORIGIN: 'https://slide.community' })
  expect(await (await shot.get()).text()).toBe(jpeg)
  expect(open).not.toHaveBeenCalled()
  expect(browser.opened).toBeGreaterThan(0)
})
