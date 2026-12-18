import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { rateLimitOf } from '../worker-config'

const platform = await getPlatformProxy<Env>({
  persist: false,
  assetsDirectory: ASSETS_DIRECTORY.production,
  worker: await resolvedWorker('production'),
})
const enabled = await getPlatformProxy<Pick<Env, 'TRANSLATION_STREAM'>>({
  persist: false,
  worker: { env: { TRANSLATION_STREAM: { type: 'text', value: 'on' } } },
})
const disabled = await getPlatformProxy<Pick<Env, 'TRANSLATION_STREAM'>>({
  persist: false,
  worker: { env: { TRANSLATION_STREAM: { type: 'text', value: '' } } },
})
const run = vi.fn()
const viewer = vi.fn(async () => ({ success: true }))
const limit = vi.fn<RateLimit['limit']>(async () => ({ success: false }))
const env = {
  ...testEnv(platform.env),
  TRANSLATION_STREAM: disabled.env.TRANSLATION_STREAM,
  AI: new Proxy(platform.env.AI, {
    get(target, key) {
      return key === 'run' ? run : Reflect.get(target, key)
    },
  }),
  TRANSLATION_STREAM_RATE_LIMITER: { limit },
  VIEWER_RATE_LIMITER: { limit: viewer },
} satisfies Env

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env, 'alice')
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  await setTranslationAllowed(env.DB, OWNER_ID, true, 2)
})
beforeEach(() => {
  limit.mockReset()
  viewer.mockClear()
  run.mockClear()
})
afterAll(async () => {
  await enabled.dispose()
  await platform.dispose()
})

const ip = '192.0.2.1'
const legacy = '/api/public/translations/alice/talk'
const stream = legacy + '/stream'

function post(address?: string, path = stream, bindings: Env = env) {
  const headers = new Headers({
    Origin: TEST_ORIGIN,
    'Content-Type': 'application/json',
  })
  if (address) headers.set('CF-Connecting-IP', address)
  const texts = ['次']
  const body = JSON.stringify(
    path === legacy
      ? { target: 'en', texts }
      : { target: 'en', pages: [{ page: 1, texts }] },
  )
  return server.fetch(
    new Request(new URL(path, TEST_ORIGIN), { method: 'POST', headers, body }),
    bindings,
  )
}

test.each([
  ['on', enabled.env.TRANSLATION_STREAM],
  ['off', env.TRANSLATION_STREAM],
] as const)(
  'F50-AC236: Given streaming is %s, When the IP is over budget, Then 429 precedes translation and storage',
  async (_, flag) => {
    // The platform omits production translation limits. Enable translation
    // so that the IP limit is the first refusal even with the flag on.
    const response = await post(ip, stream, {
      ...env,
      TRANSLATION_STREAM: flag,
      TRANSLATION_LIMITS: {
        uncheckedSentencesAccepted: true,
        monthlyBudgetUnits: 1000,
        authorMonthlyBudgetUnits: 1000,
        unitsPerMillionChars: 100,
        authorWindowSeconds: 3600,
        authorPagesPerWindow: 100,
        maxSentences: 5,
        maxSentenceChars: 20,
        maxTotalChars: 40,
      },
    })
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({
      error: 'Too many requests; retry later',
      code: 'rate_limited',
    })
    expect(run).not.toHaveBeenCalled()
    for (const table of ['translation_usage', 'page_translations']) {
      expect(await env.DB.prepare(`SELECT * FROM ${table}`).first()).toBeNull()
    }
  },
)

test('F50-AC236: Given streaming is off, When one IP sends 31 requests, Then only its last request is refused and another IP passes', async () => {
  const counts = new Map<string, number>()
  limit.mockImplementation(async ({ key }) => {
    const count = (counts.get(key) ?? 0) + 1
    counts.set(key, count)
    return { success: count <= 30 }
  })
  for (let i = 0; i < 30; i++) {
    expect((await post(ip)).status).toBe(404)
  }
  expect((await post(ip)).status).toBe(429)
  expect((await post('192.0.2.2')).status).toBe(404)
})

test('F50-AC236: Given IPv6 and IPv4 clients, When they request streams, Then IPv6 shares a /64 key and IPv4 uses the address', async () => {
  await post('2001:db8:a:b::1')
  await post('2001:db8:a:b:c:d:e:f')
  await post(ip)
  expect(limit.mock.calls.map(([{ key }]) => key)).toEqual([
    '2001:0db8:000a:000b::/64',
    '2001:0db8:000a:000b::/64',
    ip,
  ])
})

test('F50-AC236: Given no CF-Connecting-IP, When a stream is requested, Then the limiter is skipped', async () => {
  expect((await post()).status).toBe(404)
  expect(limit).not.toHaveBeenCalled()
})

test('F50-AC236: Given an exhausted stream budget, When the same IP uses the legacy route, Then only the legacy request uses the viewer budget', async () => {
  expect((await post(ip)).status).toBe(429)
  expect((await post(ip, legacy + '/%73tream')).status).toBe(429)
  expect(viewer).not.toHaveBeenCalled()
  expect((await post(ip, legacy)).status).toBe(200)
  expect(viewer).toHaveBeenCalledOnce()
})

test('F50-AC236: Given the production Worker, When the stream budget is read, Then it allows 30 requests per 60 seconds', async () => {
  const budget = rateLimitOf(
    await resolvedWorker('production'),
    'TRANSLATION_STREAM_RATE_LIMITER',
  )
  expect(budget).toEqual({ limit: 30, period: 60 })
})
