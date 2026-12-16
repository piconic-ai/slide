import puppeteer from '@cloudflare/puppeteer'
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import { resetTables, seedPublic, testEnv } from '../publication/test-support'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { getPlatformProxy } from '../test-platform'
import { launchBrowser, takeCoverShot } from './serve-routes'
import { FLAT_SHOT_BYTES, SHOT_DEADLINE_MS, shotUrl } from './shot'
import { takeTranslatedShot } from './translated-shot-routes'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
await applyMigrations(db)
beforeEach(() => resetTables(db))
afterEach(() => {
  vi.restoreAllMocks()
})
afterAll(() => platform.dispose())

const deck = 'https://deck.example'
const image = 'p'.repeat(FLAT_SHOT_BYTES)
const outcomes = ['succeeds', 'rejects'] as const

async function setup(outcome: (typeof outcomes)[number]) {
  const events: string[] = []
  const env = testEnv(platform.env)
  const binding: FakeBrowserBinding = {
    shoot: () => {
      events.push('screenshot')
      return new Response(image)
    },
    evaluate: async (question) => {
      const { message } = question as { message: { type: string; id: string } }
      const reply = (data: unknown) => ({ origin: deck, fromFrame: true, data })
      const { type, id } = message
      if (type === 'slide:text-request')
        return reply({ type: 'slide:text', page: 1, id, texts: ['本文'] })
      if (type === 'slide:translation')
        return reply({ type: 'slide:translated', id })
      return reply({ type: 'slide:page', page: 1, total: 5 })
    },
  }
  Object.assign(env.BROWSER, binding)
  const browser = await launchBrowser(env.BROWSER)
  const page = await browser.newPage()
  page.bringToFront = async () => {
    events.push('bringToFront')
    if (outcome === 'rejects') throw new Error('unsupported')
  }
  return { env, browser, page, events }
}

test.each(outcomes)(
  'F50-AC218: Given bringToFront %s, When taking the original cover, Then it runs before the screenshot and the image is returned',
  async (outcome) => {
    const deploymentId = await seedPublic(db, 'talk', 100, 'Talk')
    const { env, browser, page, events } = await setup(outcome)
    vi.spyOn(puppeteer, 'launch').mockResolvedValueOnce(browser)
    vi.spyOn(browser, 'newPage').mockResolvedValueOnce(page)
    const request = new Request(shotUrl({ kind: 'cover', deploymentId }))
    const response = await takeCoverShot(env, request)
    expect(events).toEqual(['bringToFront', 'screenshot'])
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(image)
  },
)

test.each(outcomes)(
  'F50-AC218: Given bringToFront %s, When taking the English cover, Then it runs before the screenshot and the image is returned',
  async (outcome) => {
    const { page, events } = await setup(outcome)
    const result = await takeTranslatedShot(page, {
      viewer: 'https://viewer.example',
      deck,
      target: { kind: 'cover', deploymentId: 'deck' },
      limits: {
        kind: 'on',
        monthlyBudgetUnits: 10,
        authorMonthlyBudgetUnits: 1,
        unitsPerMillionChars: 1,
        authorWindowSeconds: 60,
        authorPagesPerWindow: 1,
        caps: { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 30 },
      },
      translate: async () => ({ kind: 'translated', texts: ['Body'] }),
      waitUntil: vi.fn(),
      remainingMs: SHOT_DEADLINE_MS,
    })
    expect(events).toEqual(['bringToFront', 'screenshot'])
    expect(result).toMatchObject({
      kind: 'shot',
      bytes: new TextEncoder().encode(image),
    })
  },
)
