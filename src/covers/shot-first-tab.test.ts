import puppeteer from '@cloudflare/puppeteer'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { getPlatformProxy } from '../test-platform'
import { ASSETS_DIRECTORY, resolvedWorker } from '../test-worker-config'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'
import { launchBrowser, openShotPage, takeCoverShot } from './serve-routes'
import { FLAT_SHOT_BYTES, shotUrl } from './shot'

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
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterAll(() => platform.dispose())

test('F05-AC14: Given two open tabs, When selecting a shot page, Then the first tab is reused without opening another', async () => {
  const browser = await launchBrowser(testEnv(platform.env).BROWSER)
  const first = await browser.newPage()
  const second = await browser.newPage()
  browser.pages = async () => [first, second]
  const create = vi.spyOn(browser, 'newPage')
  expect(await openShotPage(browser)).toBe(first)
  expect(create).not.toHaveBeenCalled()
})

test.each(['no tabs', 'a failed lookup'])(
  'F05-AC14: Given %s, When selecting a shot page, Then one new tab is returned',
  async (scenario) => {
    const browser = await launchBrowser(testEnv(platform.env).BROWSER)
    if (scenario === 'a failed lookup') {
      vi.spyOn(browser, 'pages').mockRejectedValueOnce(
        new Error('Lookup failed'),
      )
    }
    const page = await browser.newPage()
    const create = vi.spyOn(browser, 'newPage').mockResolvedValueOnce(page)
    expect(await openShotPage(browser)).toBe(page)
    expect(create).toHaveBeenCalledOnce()
  },
)

test('F50-AC243: Given no tabs, When opening a tab fails, Then the caller receives the failure', async () => {
  const browser = await launchBrowser(testEnv(platform.env).BROWSER)
  const error = new Error('Cannot open page')
  vi.spyOn(browser, 'newPage').mockRejectedValueOnce(error)
  await expect(openShotPage(browser)).rejects.toBe(error)
})

const jpeg = 'cover'.padEnd(FLAT_SHOT_BYTES)

async function setup() {
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const env = testEnv(platform.env)
  const binding: FakeBrowserBinding = {
    shoot: () => new Response(jpeg),
    evaluate: async (question) => {
      const { message } = question as { message: { type: string; id: string } }
      const reply = (data: unknown) => ({
        origin: `https://d-${id}.content.example`,
        fromFrame: true,
        data,
      })
      if (message.type === 'slide:text-request')
        return reply({
          type: 'slide:text',
          page: 1,
          id: message.id,
          texts: ['本文'],
        })
      if (message.type === 'slide:translation')
        return reply({ type: 'slide:translated', id: message.id })
      return reply({ type: 'slide:page', page: 1, total: 5 })
    },
  }
  const state = Object.assign(env.BROWSER, binding)
  const browser = await launchBrowser(state)
  env.TRANSLATION_LIMITS = {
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
  const run = async (_model: string, input: { messages: ChatMessage[] }) => {
    const { pages } = readModelInput(input.messages)
    const content = modelLines(pages, 'ja', () => 'Body')
    return { choices: [{ message: { content } }] }
  }
  env.AI = new Proxy(env.AI, {
    get(target, key) {
      return key === 'run' ? run : Reflect.get(target, key)
    },
  })
  const get = (kind: string) =>
    kind === 'English'
      ? server.fetch(new Request(`${TEST_ORIGIN}/covers/en/${id}.jpg`), env)
      : takeCoverShot(
          env,
          new Request(shotUrl({ kind: 'cover', deploymentId: id })),
        )
  return { browser, state, get }
}

test.each(['original', 'English'])(
  'F05-AC14, F50-AC239: Given a blank tab, When taking the %s cover, Then that tab captures the JPEG without opening another',
  async (kind) => {
    const { browser, state, get } = await setup()
    const first = await browser.newPage()
    browser.pages = async () => [first]
    const screenshot = vi.spyOn(first, 'screenshot')
    const create = vi.spyOn(browser, 'newPage')
    using launch = vi.spyOn(puppeteer, 'launch')
    launch.mockResolvedValueOnce(browser)

    const response = await get(kind)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(jpeg)
    expect(screenshot).toHaveBeenCalledOnce()
    expect(create).not.toHaveBeenCalled()
    expect(state.closed).toBe(1)
  },
)

test.each(['original', 'English'])(
  'F05-AC14, F50-AC239: Given no tabs, When taking the %s cover, Then one new tab captures the JPEG',
  async (kind) => {
    const { browser, state, get } = await setup()
    const create = vi.spyOn(browser, 'newPage')
    using launch = vi.spyOn(puppeteer, 'launch')
    launch.mockResolvedValueOnce(browser)

    const response = await get(kind)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(jpeg)
    expect(create).toHaveBeenCalledOnce()
    expect(state.closed).toBe(1)
  },
)

test.each(['original', 'English'])(
  'F05-AC18, F50-AC243: Given a failed tab lookup, When opening a tab for the %s cover also fails, Then the browser closes and 503 allows a later retry',
  async (kind) => {
    const { browser, state, get } = await setup()
    const list = vi.spyOn(browser, 'pages')
    list.mockRejectedValueOnce(new Error('Cannot list tabs'))
    const create = vi.spyOn(browser, 'newPage')
    create.mockRejectedValueOnce(new Error('Cannot open page'))
    using launch = vi.spyOn(puppeteer, 'launch')
    launch.mockResolvedValueOnce(browser)

    const response = await get(kind)
    expect(list).toHaveBeenCalledOnce()
    expect(create).toHaveBeenCalledOnce()
    expect(state.closed).toBe(1)
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('')
    expect(response.headers.has('Location')).toBe(false)
    expect(response.headers.get('Cache-Control')).toBe(
      kind === 'English' ? 'no-cache' : 'public, max-age=60',
    )
    expect(response.headers.get('Retry-After')).toBe(
      kind === 'English' ? '60' : null,
    )
  },
)
