import { chromium, firefox, webkit, type Browser } from 'playwright'
import { openTestBrowser } from '../test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = withInvited(testEnv(platform.env))

let browser: Browser
let alice = ''
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  alice = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  const name = process.env.BROWSER ?? 'chromium'
  const engine = { chromium, firefox, webkit }[name]
  if (!engine) throw new Error('Unknown browser: ' + name)
  browser = await openTestBrowser(engine)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test.each([
  [375, true],
  [1280, true],
  [375, false],
] as const)(
  'F32-AC21: Given Alice on Bob’s profile at %ipx with scripts %s, when she uses the action menu, then it fits the screen and reaches the correct confirmation',
  async (width, javaScriptEnabled) => {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      locale: 'ja-JP',
      javaScriptEnabled,
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== TEST_ORIGIN) return route.abort()
      const { origin: _origin, ...headers } = await route.request().allHeaders()
      headers.cookie = alice
      headers['accept-language'] = 'ja-JP'
      const response = await server.fetch(new Request(url, { headers }), env)
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    await page.goto(`${TEST_ORIGIN}/@bob`)
    const opener = page.locator('.profile-menu > summary')
    await opener.click()
    const item = page.getByRole('link', { name: 'この人をブロック' })
    await expect.poll(() => item.isVisible()).toBe(true)
    const box = await page.locator('.profile-menu .menu-items').boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    if (javaScriptEnabled) {
      await expect.poll(() => opener.getAttribute('aria-expanded')).toBe('true')
      await item.focus()
      await page.keyboard.press('Escape')
      await expect.poll(() => item.isVisible()).toBe(false)
      expect(await opener.evaluate((el) => el === document.activeElement)).toBe(
        true,
      )
      await opener.click()
      await page.locator('h1').click()
      await expect.poll(() => item.isVisible()).toBe(false)
      await opener.click()
    }
    await item.click()
    const form = page.locator('form[action="/blocks"]')
    await form.waitFor()
    expect(await form.locator('[name=handle]').inputValue()).toBe('bob')
    expect(await form.locator('[name=slide]').inputValue()).toBe('/@bob')
    await page.close()
  },
  20000,
)
