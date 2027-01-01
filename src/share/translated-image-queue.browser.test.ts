import type { Locator, Request } from 'playwright'
import { expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { serve } from './test-page-nav-browser'

const cover =
  '.timeline-card-body a.card-cover.compact-slide .deck-cover > img[data-cover]:visible'

/** Matches the path of a small cover in English. */
const ENGLISH = /\/covers\/small\/\d+\/en\//

async function nearby(covers: Locator) {
  return covers.evaluateAll(async (images: HTMLImageElement[]) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(resolve))
    return images
      .map((image) => {
        const { top, bottom, left, right } = image.getBoundingClientRect()
        const url = image.src.replace(/(\/small\/\d+\/)/, '$1en/')
        const down = Math.max(0, -bottom, top - innerHeight)
        const aside = Math.max(0, -right, left - innerWidth)
        return { url, down, aside }
      })
      .filter(({ down, aside }) => down <= innerHeight && aside <= innerWidth)
      .sort((a, b) => Math.max(a.down, a.aside) - Math.max(b.down, b.aside))
      .map(({ url }) => url)
  })
}

test('F50-AC322: Given twenty-four home covers, When the reader scrolls with two requests pending, Then only the nearest eligible covers start as slots open', async () => {
  const platform = await getPlatformProxy<Env>({ persist: false })
  const env = Object.assign(testEnv(platform.env), {
    CONTENT_ORIGIN: 'https://content.example',
    TRANSLATED_COVER_SHOTS: 'on',
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
  })
  const browser = await openTestBrowser()
  const gates = new Map<Request, () => void>()
  function open(request: Request) {
    gates.get(request)?.()
    gates.delete(request)
  }
  try {
    await applyMigrations(env.DB)
    await signIn(env)
    for (let i = 1; i <= 24; i++)
      await seedPublic(env.DB, 'sky' + i, i, '青い空')
    const page = await browser.newPage({
      viewport: { width: 390, height: 300 },
      // A cover that comes late grows into its place, and is further away meanwhile.
      reducedMotion: 'reduce',
    })
    const data = await page.evaluate(() =>
      document.createElement('canvas').toDataURL('image/jpeg'),
    )
    const body = Buffer.from(data.split(',')[1], 'base64')
    const pending = new Set<Request>()
    // Keep successful requests in start order, even if they finish out of order.
    const requests = new Set<Request>()
    const urls = (type: string) =>
      [...requests].filter((r) => r.resourceType() === type).map((r) => r.url())
    let peak: number | undefined
    const overlaps: string[] = []
    page.on('request', (request) => {
      if (!ENGLISH.test(request.url())) return
      pending.add(request)
      requests.add(request)
      if (peak === undefined) return
      peak = Math.max(peak, pending.size)
      for (const other of pending)
        if (other !== request && other.url() === request.url())
          overlaps.push(request.url())
    })
    page.on('requestfinished', (request) => {
      pending.delete(request)
      open(request)
    })
    page.on('requestfailed', (request) => {
      pending.delete(request)
      requests.delete(request)
      open(request)
    })
    await page.route('**/*', async (route) => {
      const url = route.request().url()
      if (!url.startsWith(TEST_ORIGIN + '/covers/')) return serve(route, env)
      if (ENGLISH.test(url)) {
        const request = route.request()
        if (!pending.has(request)) return
        const gate = Promise.withResolvers<void>()
        gates.set(request, gate.resolve)
        await gate.promise
        if (!pending.has(request)) return
      }
      return route.fulfill({
        contentType: 'image/jpeg',
        body,
        headers: { 'Cache-Control': 'no-cache' },
      })
    })
    await page.goto(TEST_ORIGIN + '/?lang=en')
    await stylesApplied(page)
    const list = page.locator('.home-slides')
    const images = list.locator(cover)
    await list.getByRole('button', { name: 'Show more' }).click()
    await expect.poll(() => images.count()).toBe(24)
    await page.evaluate(() => {
      window.scrollTo(0, 0)
      // The focus went on to the first that came.
      document.querySelector('.home-slides .slide-row')!.scrollTo(0, 0)
    })
    await images.evaluateAll((nodes: HTMLImageElement[]) =>
      Promise.all(
        nodes.map((node) => {
          node.loading = 'eager'
          return node.decode()
        }),
      ),
    )
    const before = new Set(await nearby(images))
    expect(before.size).toBeGreaterThan(2)
    // Cancellation events for the initial DOM can trail replacement requests.
    await expect.poll(() => pending.size).toBe(2)
    peak = pending.size
    const initial = new Set(urls('fetch'))
    expect(initial.size).toBe(2)
    expect(urls('fetch')).toHaveLength(2)
    for (const url of initial) expect(before).toContain(url)
    await images
      .nth(16)
      // Down the page, and along the row that they stand in.
      .evaluate((node) =>
        node.scrollIntoView({ block: 'center', inline: 'center' }),
      )
    const after = await nearby(images)
    // Each slot gets a layer, but only the nearest copy starts a fetch.
    const next = [...new Set(after)].filter((url) => !initial.has(url))
    expect(next.length).toBeGreaterThan(1)
    expect(before).not.toContain(next[0])
    expect(new Set([...before, ...after]).size).toBeLessThan(24)
    const expected = [...initial, ...next]
    await expect
      .poll(async () => {
        const nextGate = gates.keys().next().value
        if (nextGate) open(nextGate)
        return list.locator(cover + ' + img[src*="/en/"]').count()
      })
      .toBe(after.length)
    expect(urls('fetch')).toEqual(expected)
    for (const url of urls('image')) expect(after).toContain(url)
    expect(overlaps).toEqual([])
    expect(peak).toBe(2)
  } finally {
    for (const request of gates.keys()) open(request)
    await browser.close()
    await platform.dispose()
  }
})
