import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import { setup } from './test-translated-cover-cache'
import { translatedShotBudgetKey } from './translated-image-shot'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'
import { pageShotBudgetKey } from './shot'
import * as shots from './translated-shot-routes'

const platform = await getPlatformProxy<Env>()
const db = platform.env.DB
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())
afterEach(() => {
  vi.restoreAllMocks()
})

const start = Date.now()
async function fixture(text = '本文') {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = { ...testEnv(platform.env) }
  Object.assign(env, {
    TRANSLATED_COVER_SHOTS: 'on',
    CONTENT_ORIGIN: 'https://content.example',
  })
  const ports = {
    now: clock,
    miss: (request: Request) => takeTranslatedCoverShot(env, request, () => {}),
    send: (request: Request, ctx: ExecutionContext) =>
      server.fetch(request, env, ctx),
  }
  const shot = await setup(id, TEST_ORIGIN, ports, text)
  const browser = Object.assign(env.BROWSER, shot.browser, { opened: 0 })
  env.AI = new Proxy(platform.env.AI, {
    get: (target, key) => (key === 'run' ? shot.run : Reflect.get(target, key)),
  })
  const pageLimit = vi.fn(async () => ({ success: true }))
  env.PAGE_SHOT_RATE_LIMITER = { limit: pageLimit }
  env.TRANSLATED_COVER_SHOT_RATE_LIMITER = { limit: shot.limit }
  env.TRANSLATION_LIMITS = shot.limits
  return { ...shot, browser, clock, pageLimit, ports }
}

async function empty(
  response: Response,
  status: number,
  delay: string | null = null,
) {
  expect(response.status).toBe(status)
  expect(response.headers.get('Cache-Control')).toBe('no-cache')
  expect(response.headers.get('Retry-After')).toBe(delay)
  expect(await response.text()).toBe('')
}

test('F50-AC246: Given an exhausted English cover allowance, When originals are requested, Then their images and page allowance remain available', async () => {
  const { get, id, limit, pageLimit, ports, browser } = await fixture()
  limit.mockResolvedValueOnce({ success: false })
  await empty(await get(), 503, '60')
  for (const path of [id + '.jpg', id + '/1.jpg']) {
    const response = await get(path)
    expect(response.status).toBe(200)
    expect(response.headers.get('ETag')).toBeTruthy()
  }
  const other = await seedPublic(db, 'other', 2, 'Other')
  browser.evaluate = (await setup(other, TEST_ORIGIN, ports)).browser.evaluate
  expect((await get('en/' + other + '.jpg')).status).toBe(200)
  expect(pageLimit.mock.calls).toEqual([[{ key: pageShotBudgetKey(id) }]])
  const budget = (deploymentId: string) =>
    translatedShotBudgetKey({ kind: 'cover', deploymentId }, 'en')
  expect(limit.mock.calls).toEqual([
    [{ key: budget(id) }],
    [{ key: budget(other) }],
  ])
})

test('F50-AC258: Given a rate refusal, When the allowance returns, Then the uncached 503 with a 60 second delay no longer blocks capture', async () => {
  const { get, limit, browser, stored } = await fixture()
  limit.mockResolvedValueOnce({ success: false })
  await empty(await get(), 503, '60')
  expect(stored.size).toBe(0)
  expect(browser.opened).toBe(0)
  expect((await get()).status).toBe(200)
  expect(browser.opened).toBe(1)
})

test.each([
  ['same-language', 1],
  ['other-language', 1],
  // What the limits or the reading of today said may be another a day later.
  ['no-text', 2],
  ['too-many', 2],
] as const)(
  'F50-AC297 F50-AC298: Given a confirmed exclusion (%s), When requested twice within one day and once after, Then all are empty 204s, with %i launches',
  async (reason, launches) => {
    const { get, browser, clock } = await fixture()
    vi.spyOn(shots, 'takeTranslatedShot').mockResolvedValue({
      kind: 'not-needed',
      reason,
    })
    await empty(await get(), 204)
    clock.mockReturnValue(start + 86_399_000)
    await empty(await get(), 204)
    expect(browser.opened).toBe(1)
    clock.mockReturnValue(start + 86_400_000)
    await empty(await get(), 204)
    expect(browser.opened).toBe(launches)
  },
)

test.each([
  [99, 0],
  [100, 1],
])(
  'F50-AC258: Given a budget refusal, When the budget recovers, Then no failure memo delays a new attempt (%i units)',
  async (budget, launches) => {
    const { get, limits, browser, stored, run } = await fixture(
      '文'.repeat(101),
    )
    limits.monthlyBudgetUnits = budget
    await empty(await get(), 503)
    expect(stored.size).toBe(0)
    expect(browser.opened).toBe(launches)
    expect(run).not.toHaveBeenCalled()
    limits.monthlyBudgetUnits = 101
    expect((await get()).status).toBe(200)
    expect(browser.opened).toBe(launches + 1)
  },
)

test('F50-AC243: Given a transient failure, When the clock advances, Then the delay counts down and the memo expires', async () => {
  const { get, browser, clock, stored } = await fixture()
  vi.spyOn(browser, 'shoot').mockReturnValueOnce(
    new Response(null, { status: 500 }),
  )
  await empty(await get(), 503, '60')
  const [memo] = stored.values()
  expect(memo.response.status).toBe(503)
  expect(memo.response.headers.get('Content-Type')).toBe('application/json')
  for (const [seconds, delay] of [
    [0, '60'],
    [59, '1'],
    [60, null],
  ] as const) {
    clock.mockReturnValue(start + seconds * 1000)
    const response = await get()
    if (delay) await empty(response, 503, delay)
    else expect(response.status).toBe(200)
    expect(browser.opened).toBe(delay ? 1 : 2)
  }
})

const exclusion = { kind: 'not-needed', reason: 'no-text' }
const record = { language: 'en', value: exclusion }
test.each([
  [
    'missing JPEG',
    new Response(null, { headers: { 'Content-Type': 'image/jpeg' } }),
  ],
  ['unknown type', new Response('image')],
  [
    'invalid delay',
    new Response(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store', 'Retry-After': '1' },
    }),
  ],
  [
    'invalid JSON',
    new Response('{', {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }),
  ],
  [
    'total',
    Response.json({
      language: 'en',
      value: { kind: 'total', total: 1 },
      savedMs: start,
    }),
  ],
  ['future', Response.json({ ...record, savedMs: start + 1 })],
  ['expired', Response.json({ ...record, savedMs: start - 86_400_000 })],
] as const)(
  'F50-AC243: Given broken cache responses, When fetched, Then no budget refusal or direct capture is inferred (%s)',
  async (_, response) => {
    const { get, fetch, browser, limit } = await fixture()
    fetch.mockResolvedValueOnce(response)
    await empty(await get(), 503, '60')
    expect(fetch).toHaveBeenCalledOnce()
    expect(limit).not.toHaveBeenCalled()
    expect(browser.opened).toBe(0)
  },
)
