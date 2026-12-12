import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import type { Browser, Page } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { japaneseOutside } from './test-japanese'

// The page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = testEnv(platform.env)

/** A 1x1 transparent PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)

let browser: Browser
beforeAll(async () => {
  await applyMigrations(db)
  browser = await openTestBrowser()
})
beforeEach(async () => {
  await resetTables(db)
  // Signing in records the handle "owner".
  await signIn(env)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function openTop({ locale = 'ja-JP', failFirstList = false } = {}) {
  const page = await browser.newPage({ locale })
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    if (failFirstList && url.pathname === '/api/public/slides') {
      failFirstList = false
      return route.fulfill({ status: 500, body: 'error' })
    }
    // The carousel's faces come from Gravatar, which the test cannot reach;
    // the service answers 404 and the browser logs it. The faces are not what
    // this test looks at, so a one-pixel picture stands in for each.
    if (url.pathname.startsWith('/avatars/'))
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: PIXEL,
      })
    // Miniflare's local proxy refuses an Origin outside its own hostnames,
    // as DNS rebinding protection; module scripts send one. Deployed
    // Workers have no such check.
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}/`)
  return { page, errors }
}

const titles = (page: Page) =>
  page
    .locator('.timeline-list .timeline-card .deck-cover-name')
    .allTextContents()

test('Given public decks, When an English reader opens the top page and switches to Japanese, Then the grid loads under the page CSP in the chosen language', async () => {
  await seedPublic(db, 'old', 100, 'Old talk')
  await seedPublic(db, 'new', 200, '<b>New</b> talk')
  const { page, errors } = await openTop({ locale: 'en-US' })
  await page.locator('.timeline-list:not(.timeline-loading)').waitFor()
  expect(await titles(page)).toEqual(['<b>New</b> talk', 'Old talk'])
  expect(
    await page
      .locator('.timeline-list a.compact-slide')
      .first()
      .getAttribute('href'),
  ).toBe('/@owner/new')
  expect(
    await page
      .locator('.timeline-list .card-meta a')
      .first()
      .getAttribute('href'),
  ).toBe('/@owner')
  expect(
    await page.locator('[role="tabpanel"]:visible .timeline-loading').count(),
  ).toBe(0)
  const author = page.locator('.timeline-list .card-author').first()
  expect(await page.locator('html').getAttribute('lang')).toBe('en')
  expect(await author.textContent()).toContain('@owner')
  expect(await author.locator('.card-author-face').count()).toBe(1)
  expect(await page.locator('.timeline-list time').count()).toBe(0)
  expect(japaneseOutside(await page.content())).toEqual([])
  expect(errors).toEqual([])

  await page.getByRole('link', { name: '日本語' }).click()
  await page.waitForURL(`${TEST_ORIGIN}/?lang=ja`)
  expect(await page.locator('html').getAttribute('lang')).toBe('ja')
  await page.goto(`${TEST_ORIGIN}/`)
  expect(await page.locator('html').getAttribute('lang')).toBe('ja')
  await expect.poll(() => author.textContent()).toContain('@owner')
  expect(errors).toEqual([])
  await page.close()
})

test.each([
  ['ja-JP', '読み込めませんでした。', 'もう一度読み込む', 'もっと見る'],
  ['en-US', 'Could not load.', 'Try again', 'Show more'],
])(
  'F44-AC14, F44-AC36: Given a failed continuation in %s, When the reader retries, Then the first cards remain and the next one is added',
  async (locale, failure, retry, more) => {
    // Twelve come with the page; the thirteenth stands after them.
    const titles = Array.from({ length: 13 }, (_, index) => `Talk ${index}`)
    for (const [index, title] of titles.entries())
      await seedPublic(db, `deck-${index}`, 100 - index, title)
    const { page } = await openTop({ locale, failFirstList: true })
    const panel = page.locator('#home-tab-all-panel')
    const note = panel.getByRole('status')
    await note.getByText(failure).waitFor()
    const covers = panel.locator('.deck-cover-name')
    expect(await covers.allTextContents()).toEqual(titles.slice(0, 12))
    await note.getByRole('button', { name: retry }).click()
    await panel.getByRole('button', { name: more }).click()
    await expect.poll(() => covers.allTextContents()).toEqual(titles)
    expect(await panel.getByRole('status').count()).toBe(0)
    if (locale === 'en-US')
      expect(japaneseOutside(await page.content())).toEqual([])
    await page.close()
  },
)

test('F44-AC10: Given ten public decks, When the list is viewed at desktop and phone widths, Then its ten cards stand two across or one across without overflowing the screen', async () => {
  for (let index = 0; index < 10; index++)
    await seedPublic(
      db,
      `deck-${index}`,
      100 + index,
      `Talk number ${index} with a rather long title`,
    )
  const { page } = await openTop()
  await page.locator('.timeline-list:not(.timeline-loading)').waitFor()
  await expect
    .poll(() => page.locator('#home-tab-all-panel .timeline-card').count())
    .toBe(10)
  for (const { width, columns } of [
    { width: 1280, columns: 2 },
    // F44-AC10: one across on a narrow screen.
    { width: 375, columns: 1 },
  ]) {
    await page.setViewportSize({ width, height: 800 })
    const measured = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      lefts: [
        ...new Set(
          [...document.querySelectorAll('.timeline-list .timeline-card')].map(
            (card) => Math.round(card.getBoundingClientRect().left),
          ),
        ),
      ].length,
      cards: document.querySelectorAll('.timeline-list .timeline-card').length,
    }))
    expect(measured.scrollWidth).toBeLessThanOrEqual(width)
    expect(measured.lefts).toBe(columns)
    expect(measured.cards).toBe(10)
  }
  await page.close()
})

test('Given a browser that runs no script, When the top page opens, Then the place to drop slides and the way in show, and no heading or placeholder of a list that will never come', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== TEST_ORIGIN) return route.abort()
    const response = await server.fetch(new Request(url), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}/`)
  expect(await page.locator('[data-drop-zone="new"]').isVisible()).toBe(true)
  expect(await page.getByRole('link', { name: 'ログイン' }).isVisible()).toBe(
    true,
  )
  expect(await page.locator('#recent').isVisible()).toBe(false)
  expect(await page.locator('.timeline-loading').first().isVisible()).toBe(
    false,
  )
  await context.close()
})

test('Given a file dragged over or dropped on the place to drop slides, When its script is ready, Then the browser does not leave the page to open the file', async () => {
  const { page } = await openTop()
  const frame = page.locator('[data-drop-zone="new"]')
  const button = frame.getByRole('button', {
    name: 'HTML スライドを選ぶ（HTML・ZIP）',
  })
  await expect.poll(() => button.isEnabled()).toBe(true)
  expect(await frame.getByText('スライドをここにドロップ').count()).toBe(1)
  expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  const prevented = await page.evaluate(() =>
    ['dragover', 'drop'].map((type) => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true })
      document.querySelector('[data-drop-zone="new"] p')?.dispatchEvent(event)
      return event.defaultPrevented
    }),
  )
  expect(prevented).toEqual([true, true])
  // Elsewhere on the page the browser keeps its own behaviour.
  expect(
    await page.evaluate(() => {
      const event = new DragEvent('drop', { bubbles: true, cancelable: true })
      document.querySelector('footer')?.dispatchEvent(event)
      return event.defaultPrevented
    }),
  ).toBe(false)
  await page.close()
})
