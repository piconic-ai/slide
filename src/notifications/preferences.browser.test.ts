import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import type { Browser } from 'playwright'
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
  'F20-AC7: Given settings with JavaScript %s, When a reader changes a preference, Then only their selected kind changes in D1',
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
      const module = 'script[type="module"][src*="NotificationPreference"]'
      expect(await page.locator(module).count()).toBe(0)
      await page.getByRole('link', { name: 'Choose what you receive' }).click()
      await page
        .getByRole('heading', { name: 'Settings', exact: true })
        .waitFor()
      expect(await page.locator('#notifications form').count()).toBe(4)
      const form = page
        .locator('form')
        .filter({ has: page.locator('[name="kind"][value="followed"]') })
      if (javaScriptEnabled) {
        // The component starts when its module has run, and the page shows no
        // sign of that. Before then the button posts the form as a plain page
        // navigation, and the failure below never appears (#1093). Importing
        // the same URL settles once the module has run. (A plain `import()`
        // is rewritten by the test runner, so the page builds its own.)
        const src = await page.locator(module).getAttribute('src')
        await page.evaluate(
          (url) => new Function('url', 'return import(url)')(url),
          src,
        )
        await page.evaluate(() => {
          document.body.dataset.beforeSubmit = 'yes'
        })
        await page.route(
          '**/notifications/preferences',
          (route) => route.fulfill({ status: 503, body: '' }),
          { times: 1 },
        )
        await form.getByRole('button').click()
        await page
          .getByRole('alert')
          .filter({ hasText: 'Could not save' })
          .waitFor()
        expect(await readOptOuts(env.DB, OWNER_ID)).toEqual([])
      }
      await form.getByRole('button').click()
      await expect
        .poll(() => readOptOuts(env.DB, OWNER_ID))
        .toEqual(['followed'])
      if (!javaScriptEnabled) {
        const reopened = await openPage(browser, env, '/settings?lang=en', {
          cookie,
          context,
        })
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
