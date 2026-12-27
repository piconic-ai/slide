import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import type { Browser } from 'playwright'
import { pageReady } from '../test-page-ready'
import { openTestBrowser } from '../test-open-browser'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { OWNER_ID, signIn, testEnv } from '../publication/test-support'
import { readOptOuts, setReceive } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test.each([true, false])(
  'F20-AC7 F20-AC22: Given settings with JavaScript %s, When a reader goes there from their notifications on a phone and changes a preference, Then the way there breaks no heading, and only their selected kind changes in D1',
  async (javaScriptEnabled) => {
    await setReceive(env.DB, OWNER_ID, 'followed', true)
    const context = await browser.newContext({
      javaScriptEnabled,
      extraHTTPHeaders: { 'Accept-Language': 'en' },
    })
    try {
      const { page } = await openPage(browser, env, '/notifications?lang=en', {
        cookie,
        context,
      })
      const module = 'script[type="module"][src*="PreferenceSwitch"]'
      expect(await page.locator(module).count()).toBe(0)
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 700 })
        const tops = await page.locator('h1').evaluate((heading) => {
          const words = document.createRange()
          words.selectNodeContents(heading)
          return Array.from(words.getClientRects(), ({ top }) => top)
        })
        expect(new Set(tops).size).toBe(1)
      }
      await page.getByRole('link', { name: 'Choose what you receive' }).click()
      await page.waitForURL('**/settings/notifications')
      await page
        .getByRole('heading', { name: 'Notifications', level: 1, exact: true })
        .waitFor()
      expect(await page.locator('#notifications form').count()).toBe(4)
      const form = page
        .locator('form')
        .filter({ has: page.locator('[name="kind"][value="followed"]') })
      const receive = form.getByRole('switch', { name: 'Someone followed you' })
      expect(await receive.isChecked()).toBe(true)
      if (javaScriptEnabled) {
        // The link loads a new page, whose heading shows before its component
        // starts; until then the button submits the form as a page load (#1093).
        await pageReady(page)
        await page.evaluate(() => {
          document.body.dataset.beforeSubmit = 'yes'
        })
        let answer = () => {}
        const held = new Promise<void>((resolve) => (answer = resolve))
        await page.route(
          '**/notifications/preferences',
          async (route) => {
            await held
            await route.fulfill({ status: 503, body: '' })
          },
          { times: 1 },
        )
        // It turns with the press, and back once the service refused.
        await receive.click()
        await expect.poll(() => receive.isChecked()).toBe(false)
        answer()
        await page
          .getByRole('alert')
          .filter({ hasText: 'Could not save' })
          .waitFor()
        expect(await receive.isChecked()).toBe(true)
        expect(await readOptOuts(env.DB, OWNER_ID)).toEqual([])
      }
      await receive.click()
      await expect
        .poll(() => readOptOuts(env.DB, OWNER_ID))
        .toEqual(['followed'])
      if (!javaScriptEnabled) {
        const reopened = await openPage(
          browser,
          env,
          '/settings/notifications?lang=en',
          {
            cookie,
            context,
          },
        )
        expect(
          await reopened.page
            .locator('form:has([value="followed"]) [name="receive"]')
            .inputValue(),
        ).toBe('1')
        return
      }
      await expect
        .poll(() => form.locator('[name="receive"]').inputValue())
        .toBe('1')
      if (javaScriptEnabled)
        expect(
          await page.locator('body').getAttribute('data-before-submit'),
        ).toBe('yes')
      await page.reload()
      expect(await form.locator('[name="receive"]').inputValue()).toBe('1')
    } finally {
      await context.close()
    }
  },
)
