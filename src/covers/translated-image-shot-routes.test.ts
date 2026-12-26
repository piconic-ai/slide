// HTTP and local D1 with a stand-in browser and model. No Chrome, AI or pixels are verified.
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { decks, deployments, suspensions, translationUsage } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  linkedDeckIds,
  resetTables,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import { setTranslationAllowed } from '../translations/author-setting-store'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'
import { translatedImageShotKey } from './translated-image-shot'
import * as serveRoutes from './serve-routes'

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

const jpeg = 'English'.padEnd(8000)
const stop = () => orm.update(decks).set({ public_deployment_id: null })
const optOut = () => setTranslationAllowed(db, OWNER_ID, false, 2)
const charges = () => orm.$count(translationUsage)

async function setup(text = '本文', beforeTexts?: () => Promise<void>) {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = { ...testEnv(platform.env) }
  const binding: FakeBrowserBinding = {
    shoot: () => new Response(jpeg),
    evaluate: async (question) => {
      const { message } = question as { message: { type: string; id: string } }
      const reply = (data: unknown) => ({
        origin: `https://d-${id}.content.example`,
        fromFrame: true,
        data,
      })
      if (message.type === 'slide:text-request') {
        await beforeTexts?.()
        return reply({
          type: 'slide:text',
          page: 1,
          id: message.id,
          texts: [text],
        })
      }
      if (message.type === 'slide:translation')
        return reply({ type: 'slide:translated', id: message.id })
      return reply({ type: 'slide:page', page: 1, total: 5 })
    },
  }
  const browser = Object.assign(env.BROWSER, binding)
  const run = vi.fn(
    async (_model: string, input: { messages: ChatMessage[] }) => {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'ja', () => 'Body')
      return { choices: [{ message: { content } }] }
    },
  )
  env.AI = new Proxy(platform.env.AI, {
    get(target, key) {
      return key === 'run' ? run : Reflect.get(target, key)
    },
  })
  const limits = {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 1000,
    authorMonthlyBudgetUnits: 1000,
    unitsPerMillionChars: 1_000_000,
    authorWindowSeconds: 3600,
    authorPagesPerWindow: 100,
    maxSentences: 5,
    maxSentenceChars: 20,
    maxTotalChars: 40,
  }
  env.TRANSLATION_LIMITS = limits
  const get = (path = 'en/' + id + '.jpg', init?: RequestInit) =>
    server.fetch(new Request(TEST_ORIGIN + '/covers/' + path, init), env)
  return { id, env, get, browser, run, limits }
}

async function empty(
  response: Response,
  status: number,
  retry: string | null = null,
) {
  expect(response.status).toBe(status)
  expect(response.headers.get('Cache-Control')).toBe('no-cache')
  expect(response.headers.get('Retry-After')).toBe(retry)
  expect(response.headers.has('Cache-Tag')).toBe(false)
  expect(response.headers.has('Location')).toBe(false)
  expect(await response.text()).toBe('')
}

test('F50-AC239: Given a stand-in browser, When the flag is empty, missing or ON or limits are invalid, Then 404 precedes launch', async () => {
  const { env, get, browser } = await setup()
  const flags = await getPlatformProxy<Pick<Env, 'TRANSLATED_COVER_SHOTS'>>({
    persist: false,
    worker: {
      env: { TRANSLATED_COVER_SHOTS: { type: 'text', value: '' } },
    },
  })
  try {
    const enabled = env.TRANSLATED_COVER_SHOTS
    env.TRANSLATED_COVER_SHOTS = flags.env.TRANSLATED_COVER_SHOTS
    expect(env.TRANSLATED_COVER_SHOTS).toBe('')
    await empty(await get(), 404)
    Reflect.deleteProperty(env, 'TRANSLATED_COVER_SHOTS')
    await empty(await get(), 404)
    Reflect.set(env, 'TRANSLATED_COVER_SHOTS', 'ON')
    await empty(await get(), 404)
    env.TRANSLATED_COVER_SHOTS = enabled
    env.TRANSLATION_LIMITS = {}
    await empty(await get(), 404)
    expect(browser.opened).toBeUndefined()
  } finally {
    await flags.dispose()
  }
})

// Numbered English pages are intentionally 404 until the numbered-page design is decided (F50-AC185 second half is unmet); a later PR reverses this expectation.
test('F50-AC247: Given a stand-in browser, When paths are malformed, escaped or numbered, Then neither capture nor translation starts', async () => {
  const { id, get, browser, run } = await setup()
  // A language there are no translations into is no page of the service.
  expect((await get('fr/' + id + '.jpg')).status).toBe(404)
  for (const path of [
    'en/bad.jpg',
    'en/' + id + '%2ejpg',
    'en//' + id + '.jpg',
    ...['0', '01', '1', '200', '201', '%31'].map((n) => `en/${id}/${n}.jpg`),
  ])
    await empty(await get(path), 404)
  expect(browser.opened).toBeUndefined()
  expect(run).not.toHaveBeenCalled()
})

test('F50-AC239: Given a public cover and a stand-in browser, When HEAD or matching validators arrive, Then no launch or charge occurs and opt-out overrides both', async () => {
  const { id, get, browser } = await setup()
  const target = { kind: 'cover', deploymentId: id } as const
  const key = await translatedImageShotKey(target, 'en')
  const headers = { 'If-None-Match': key.etag }
  const requests = [
    { method: 'HEAD' },
    { headers },
    { method: 'HEAD', headers },
  ]
  for (const init of requests) {
    const response = await get(undefined, init)
    expect(response.status).toBe(init.headers ? 304 : 200)
    expect(response.headers.get('ETag')).toBe(key.etag)
    // The site adds no-transform to every 304.
    expect(response.headers.get('Cache-Control')).toBe(
      response.status === 304 ? 'no-cache, no-transform' : 'no-cache',
    )
    expect(await response.text()).toBe('')
  }
  await optOut()
  for (const init of [...requests, {}])
    await empty(await get(undefined, init), 404)
  expect(browser.opened).toBeUndefined()
  expect(await charges()).toBe(0)
})

test('F50-AC239: Given a missing deployment and a stand-in browser, When revalidated, Then 404 precedes launch', async () => {
  const { get, browser } = await setup()
  const path = 'en/' + crypto.randomUUID() + '.jpg'
  await empty(await get(path, { headers: { 'If-None-Match': '*' } }), 404)
  expect(browser.opened).toBeUndefined()
})

test.each([
  ['unpublished', stop],
  [
    'hidden',
    () =>
      orm
        .update(decks)
        .set({ hidden_at: 2, hidden_by: 'op', hidden_reason: 'abuse' }),
  ],
  [
    'unready',
    () => orm.update(deployments).set({ state: 'uploading', ready_at: null }),
  ],
  [
    'replaced',
    async () =>
      orm
        .update(decks)
        .set({ public_deployment_id: await seedDeployment(db, 'talk') }),
  ],
  [
    'suspended',
    () =>
      orm.insert(suspensions).values({
        user_id: OWNER_ID,
        reason: 'abuse',
        suspended_at: 2,
        suspended_by: 'op',
      }),
  ],
] as const)(
  'F50-AC239 F50-AC263: Given a stand-in browser and a %s deck, When revalidated, Then 404 precedes launch',
  async (_, change) => {
    const { get, browser } = await setup()
    await change()
    const headers = { 'If-None-Match': '*' }
    await empty(await get(undefined, { headers }), 404)
    await empty(await get(undefined, { method: 'HEAD' }), 404)
    expect(
      await db.prepare('SELECT * FROM deck_translations').first(),
    ).toBeNull()
    expect(
      await db.prepare('SELECT * FROM page_translations').first(),
    ).toBeNull()
    expect(browser.opened).toBeUndefined()
  },
)

// Numbered English pages are intentionally 404 until the numbered-page design is decided (F50-AC185 second half is unmet); a later PR reverses this expectation.
test('F50-AC249: Given a stand-in browser and an author cover, When requested directly in English, Then 404 precedes launch', async () => {
  const { get, browser } = await setup()
  await orm.update(deployments).set({ cover_path: 'cover.jpg' })
  await empty(await get(), 404)
  expect(browser.opened).toBeUndefined()
})

test('F50-AC240: Given an English title and Japanese body in a stand-in browser, When requested by uppercase UUID, Then the JPEG has the lowercase validator', async () => {
  using uuid = vi.spyOn(crypto, 'randomUUID')
  uuid.mockReturnValueOnce('abcdef01-2345-4678-9abc-def012345678')
  const { id, get, browser, run } = await setup()
  const target = { kind: 'cover', deploymentId: id } as const
  const key = await translatedImageShotKey(target, 'en')
  const response = await get('en/' + id.toUpperCase() + '.jpg')
  expect(response.status).toBe(200)
  expect(response.headers.has('Cache-Tag')).toBe(false)
  expect(response.headers.get('Content-Type')).toBe('image/jpeg')
  expect(response.headers.get('ETag')).toBe(key.etag)
  expect(response.headers.get('Cache-Control')).toBe('no-cache')
  expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe(
    'same-origin',
  )
  expect(await response.text()).toBe(jpeg)
  expect(browser).toMatchObject({ opened: 1, closed: 1 })
  expect(run).toHaveBeenCalledTimes(1)
})

test('F50-AC240: Given English text in a stand-in browser, When requested, Then 204 needs no translation', async () => {
  const { get, browser, run } = await setup('Body')
  await empty(await get(), 204)
  expect(browser.closed).toBe(1)
  expect(run).not.toHaveBeenCalled()
})

test.each(['viewer', 'cover'])(
  'F50-AC241 F50-AC259: Given two decks, When the %s translates first, Then the viewer and cover link both decks with one charge',
  async (first) => {
    const { env, get, run } = await setup()
    await signIn(env, 'alice')
    await seedPublic(db, 'viewer-deck', 1, 'Viewer', OWNER_ID, 'viewer')
    const viewer = async () => {
      const url = TEST_ORIGIN + '/api/public/translations/alice/viewer'
      const request = new Request(url, {
        method: 'POST',
        headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'en', texts: ['本文'] }),
      })
      expect(await (await server.fetch(request, env)).json()).toEqual({
        translated: true,
        texts: ['Body'],
      })
    }
    if (first === 'viewer') {
      await viewer()
      expect(await linkedDeckIds(db, ['本文'])).toEqual(['viewer-deck'])
    }
    expect((await get()).status).toBe(200)
    if (first === 'cover') {
      expect(await linkedDeckIds(db, ['本文'])).toEqual(['talk'])
      await viewer()
    }
    expect(await linkedDeckIds(db, ['本文'])).toEqual(['talk', 'viewer-deck'])
    expect(run).toHaveBeenCalledTimes(1)
    expect(await charges()).toBe(1)
  },
)

test('F50-AC239: Given opt-out before a stand-in browser returns text, When translation would start, Then 404 avoids model calls and charges', async () => {
  const { get, browser, run } = await setup('本文', optOut)
  await empty(await get(), 404)
  expect(browser.closed).toBe(1)
  expect(run).not.toHaveBeenCalled()
  expect(await charges()).toBe(0)
})

test('F50-AC239: Given the author opts out before translation and opts in again before the response, When requested, Then it stays 404 and the model is not called', async () => {
  const { get, browser, run } = await setup('本文', optOut)
  // Denied translations skip the screenshot, so restore permission at close.
  const { closeBrowser } = serveRoutes
  using close = vi.spyOn(serveRoutes, 'closeBrowser')
  close.mockImplementationOnce(async (instance) => {
    await closeBrowser(instance)
    await setTranslationAllowed(db, OWNER_ID, true, 3)
  })
  await empty(await get(), 404)
  expect((await get(undefined, { method: 'HEAD' })).status).toBe(200)
  expect(browser.closed).toBe(1)
  expect(run).not.toHaveBeenCalled()
  expect(await charges()).toBe(0)
})

test.each([
  ['publication stops', stop],
  ['the author opts out', optOut],
  [
    'ownership changes',
    () => orm.update(decks).set({ owner_user_id: 'other' }),
  ],
] as const)(
  'F50-AC239: Given a stand-in browser, When %s during capture, Then the JPEG is discarded with 404 and the browser closes',
  async (_, change) => {
    const { get, browser } = await setup()
    browser.shoot = async () => {
      await change()
      return new Response(jpeg)
    }
    await empty(await get(), 404)
    expect(browser.closed).toBe(1)
    expect(await charges()).toBe(1)
  },
)

test.each(['launch', 'capture'])(
  'F50-AC243: Given a stand-in browser, When %s fails, Then 503 has a sixty-second retry delay and no fallback',
  async (phase) => {
    const { get, browser } = await setup()
    browser.launchFails = phase === 'launch'
    browser.shoot = () => new Response(null, { status: 500 })
    await empty(await get(), 503, '60')
    expect(browser.closed ?? 0).toBe(phase === 'launch' ? 0 : 1)
  },
)

test.each(['monthlyBudgetUnits', 'authorMonthlyBudgetUnits'] as const)(
  'F50-AC258: Given a stand-in browser, When %s covers 99 then 100 characters, Then only the exact minimum allows launch without prepayment',
  async (budget) => {
    const { get, browser, limits } = await setup()
    limits[budget] = 99
    await empty(await get(), 503)
    expect(browser.opened).toBeUndefined()
    limits[budget] = 100
    expect((await get()).status).toBe(200)
    expect(browser.opened).toBe(1)
    expect(await charges()).toBe(1)
  },
)

test('F50-AC258: Given an exhausted author window, When requested, Then 503 has no retry delay and the stand-in browser stays closed', async () => {
  const { get, browser, limits } = await setup()
  limits.authorPagesPerWindow = 0
  await empty(await get(), 503)
  expect(browser.opened).toBeUndefined()
})

test('F50-AC258: Given room for 100 characters, When a stand-in browser returns 101, Then 503 has no retry delay or charge', async () => {
  const { get, browser, limits, run } = await setup('文'.repeat(101))
  limits.maxSentenceChars = 101
  limits.maxTotalChars = 101
  limits.monthlyBudgetUnits = 100
  await empty(await get(), 503)
  expect(browser).toMatchObject({ opened: 1, closed: 1 })
  expect(run).not.toHaveBeenCalled()
  expect(await charges()).toBe(0)
})
