// HTTP and local D1 with a stand-in browser and model. No Chrome, AI or pixels are verified.
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { translationUsage } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'
import { cacheOf } from './test-translated-cover-cache'
import { translatedImageShotKey } from './translated-image-shot'
import { takeTranslatedCoverShot } from './translated-image-shot-routes'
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
const charges = () => orm.$count(translationUsage)

async function setup() {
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
        return reply({
          type: 'slide:text',
          page: 1,
          id: message.id,
          texts: ['本文'],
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

test.each(['%65n/<id>.jpg', 'EN/<id>.jpg', 'en/<id>.jpg/', 'en'])(
  'F50-AC247: Given a public cover and a stand-in browser, When requesting /covers/%s, Then 404 precedes launch and translation',
  async (path) => {
    const { id, get, browser, run } = await setup()
    const response = await get(path.replace('<id>', id))
    expect(response.status).toBe(404)
    expect(browser.opened ?? 0).toBe(0)
    expect(run).not.toHaveBeenCalled()
  },
)

test('F50-AC246: Given a monthly budget one character short and a stand-in browser, When HEAD and a matching GET arrive, Then 200 and 304 need no launch', async () => {
  const { id, get, browser, limits } = await setup()
  limits.monthlyBudgetUnits = 99
  const target = { kind: 'cover', deploymentId: id } as const
  const { etag } = await translatedImageShotKey(target, 'en')
  const head = await get(undefined, { method: 'HEAD' })
  expect(head.status).toBe(200)
  expect(await head.text()).toBe('')
  const response = await get(undefined, { headers: { 'If-None-Match': etag } })
  expect(response.status).toBe(304)
  expect(await response.text()).toBe('')
  expect(browser.opened ?? 0).toBe(0)
})

test('F50-AC239: Given a stand-in browser and an execution context, When capture succeeds, Then waitUntil tracks the translation and the viewer reuses it without another charge', async () => {
  const { id, env, run } = await setup()
  await signIn(env, 'alice')
  const collected: Promise<unknown>[] = []
  const waitUntil = (work: Promise<unknown>) => collected.push(work)
  const { context: ctx, fetch } = cacheOf({
    now: () => Date.now(),
    miss: (request) => takeTranslatedCoverShot(env, request, waitUntil),
  })
  ctx.waitUntil = waitUntil
  const request = new Request(TEST_ORIGIN + '/covers/en/' + id + '.jpg')
  const response = await server.fetch(request, env, ctx)
  expect(response.status).toBe(200)
  expect(await response.text()).toBe(jpeg)
  expect(fetch).toHaveBeenCalledOnce()
  expect(collected.length).toBeGreaterThan(0)
  const results = await Promise.all(collected)
  expect(results).toContainEqual(
    expect.objectContaining({ kind: 'translated', texts: ['Body'] }),
  )
  expect(await charges()).toBe(1)

  const url = TEST_ORIGIN + '/api/public/translations/alice/talk'
  const viewer = new Request(url, {
    method: 'POST',
    headers: { Origin: TEST_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ target: 'en', texts: ['本文'] }),
  })
  expect(await (await server.fetch(viewer, env)).json()).toEqual({
    translated: true,
    texts: ['Body'],
  })
  expect(run).toHaveBeenCalledTimes(1)
  expect(await charges()).toBe(1)
})

test('F50-AC243: Given a stand-in browser, When newPage fails, Then the browser closes and 503 allows retry after sixty seconds without redirecting', async () => {
  const { get, browser } = await setup()
  const { launchBrowser } = serveRoutes
  using launch = vi.spyOn(serveRoutes, 'launchBrowser')
  const create = vi.fn(async () => {
    throw new Error('Cannot open page')
  })
  launch.mockImplementationOnce(async (binding) => {
    const instance = await launchBrowser(binding)
    instance.pages = async () => []
    instance.newPage = create
    return instance
  })
  const response = await get()
  expect(create).toHaveBeenCalledOnce()
  expect(response.status).toBe(503)
  expect(response.headers.get('Retry-After')).toBe('60')
  expect(response.headers.has('Location')).toBe(false)
  expect(await response.text()).toBe('')
  expect(browser).toMatchObject({ opened: 1, closed: 1 })
})
