import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  resetTables,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

// The page is public/index.html from `pnpm build`; CI builds before testing.
// The delivery origin of the slides is a stand-in here (below): that the real
// slides turn inside a card is checked with verify-slide, not by this file.
const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

/** Slides that count pages, as the embed's own browser tests do. */
const STAND_IN = `<!doctype html><title>Deck</title><h1 id="page">1</h1>
<script>
  const show = (n) => (document.querySelector('#page').textContent = n)
  let page = 1
  addEventListener('keydown', (e) => e.key === 'ArrowRight' && show(++page))
</script>`

let browser: Browser
beforeAll(async () => {
  await applyMigrations(database)
  browser = await openTestBrowser(engine)
}, 60_000)
beforeEach(async () => {
  await resetTables(database)
  await signIn(env)
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

type Options = { cookie?: string; width?: number; english?: boolean }

/** Opens the top page; the Worker answers the service, a stand-in the slides. */
async function openTop(options: Options = {}) {
  const page = await browser.newPage({
    viewport: { width: options.width ?? 1280, height: 900 },
    locale: options.english ? 'en-US' : 'ja-JP',
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.hostname.endsWith('.content.example'))
      return route.fulfill({ contentType: 'text/html', body: STAND_IN })
    if (url.origin !== TEST_ORIGIN) return route.abort()
    // Miniflare's local proxy refuses an Origin outside its own hostnames.
    const { origin: _origin, ...headers } = await route.request().allHeaders()
    if (options.cookie) headers.cookie = options.cookie
    const response = await server.fetch(new Request(url, { headers }), env)
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    })
  })
  await page.goto(`${TEST_ORIGIN}/${options.english ? '?lang=en' : ''}`)
  await page
    .locator('.timeline-list:not(.timeline-loading), .home-timeline-note')
    .first()
    .waitFor()
  return page
}

test('F44-AC27 F44-AC28: Given a card, When the mouse moves across a cover and then leaves, Then the preview changes and resets, and pressing the cover opens the viewer', async () => {
  await seedPublic(database, 'talk-1', 101, 'Talk 1', OWNER_ID)
  const page = await openTop()
  page.setDefaultTimeout(5000)
  const cover = page.getByRole('link', { name: 'Talk 1', exact: true })
  const preview = cover.locator('[data-preview-image]')
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kv7QAAAAASUVORK5CYII=',
    'base64',
  )
  await page.route('**/covers/*/*.jpg', (route) =>
    route.fulfill({ contentType: 'image/png', body: image }),
  )
  const bounds = (await cover.boundingBox())!
  await cover.hover({ position: { x: bounds.width * 0.5, y: 10 } })
  await expect.poll(() => preview.isVisible()).toBe(true)
  expect(await preview.getAttribute('src')).toMatch(/\/2.jpg$/)
  await cover.hover({ position: { x: bounds.width * 0.9, y: 10 } })
  await expect.poll(() => preview.getAttribute('src')).toMatch(/\/3.jpg$/)
  await page.mouse.move(1, 1)
  await expect.poll(() => preview.isVisible()).toBe(false)
  await cover.click()
  await page.waitForURL(TEST_ORIGIN + '/@owner/talk-1')
  await page.close()
})
