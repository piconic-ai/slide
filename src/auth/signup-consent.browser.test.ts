import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Browser } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import { openPage } from '../drops/test-browser'
import { authSession, authUser } from '../db/auth-schema'
import { accounts, invitedEmails } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { resetTables, signIn, testEnv } from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const orm = drizzle(platform.env.DB)
let browser: Browser

vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 })
const SETTLE = { timeout: 60000 }

beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  browser = await openTestBrowser()
})
beforeEach(() => resetTables(platform.env.DB))
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

/** The welcome page of someone who signed in and has no account yet. */
async function welcome() {
  const cookie = await signIn(env, 'newbie', { welcomed: false })
  const { page } = await openPage(browser, env, '/welcome', { cookie })
  await page.locator('[data-start]').waitFor(SETTLE)
  return page
}

test('F28-AC59: Given the welcome page, When the agreement box is not ticked, Then "Get started" is disabled, and it is enabled while the box is ticked', async () => {
  const page = await welcome()
  try {
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 800 })
      const start = page.locator('[data-start]')
      const box = page.locator('[data-terms]')
      await expect.poll(() => start.isDisabled(), SETTLE).toBe(true)
      await box.check()
      await expect.poll(() => start.isEnabled(), SETTLE).toBe(true)
      await box.uncheck()
      await expect.poll(() => start.isDisabled(), SETTLE).toBe(true)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true)
    }
  } finally {
    await page.context().close()
  }
})

test('F28-AC63: Given the welcome page, When "Leave without signing up" is pressed, Then the records are gone and the top page opens', async () => {
  const page = await welcome()
  expect(await orm.$count(authUser)).toBe(1)
  await page.getByRole('button', { name: '登録せずに終了する' }).click()
  await page.waitForURL(/\/$/, SETTLE)
  expect(await orm.$count(authUser)).toBe(0)
  expect(await orm.$count(authSession)).toBe(0)
  // The operator's invitation is not part of what the person made.
  expect(await orm.$count(invitedEmails)).toBe(1)
  await page.context().close()
})

test.each(['ja', 'en'] as const)(
  'F28-AC59, F28-AC60: Given %s and scripts disabled, When a newcomer submits without agreement and retries with it, Then the form retains the inputs and registers them',
  async (lang) => {
    const cookie = await signIn(env, 'newbie', { welcomed: false })
    const context = await browser.newContext({
      javaScriptEnabled: false,
      extraHTTPHeaders: { 'Accept-Language': lang },
    })
    try {
      const { page } = await openPage(
        browser,
        env,
        '/welcome?to=%2Fmy%2Fslides',
        {
          cookie,
          context,
        },
      )
      await page.locator('[name="handle"]').fill('newbie')
      await page.locator('[name="name"]').fill('Newbie')
      await page.locator('[data-start]').click()
      await page.getByRole('alert').waitFor()
      expect(await page.locator('html').getAttribute('lang')).toBe(lang)
      expect(await page.locator('input[name="to"]').inputValue()).toBe(
        '/my/slides',
      )
      expect(
        await page
          .locator('script[type="module"][src*="SignupConsent"]')
          .count(),
      ).toBe(1)
      expect(await orm.$count(accounts)).toBe(0)
      expect(await page.locator('[name="handle"]').inputValue()).toBe('newbie')
      expect(await page.locator('[name="name"]').inputValue()).toBe('Newbie')
      await page.locator('[data-terms]').check()
      await page.locator('[data-start]').click()
      await page.waitForURL((url) => url.pathname !== '/welcome', SETTLE)
      expect(await orm.$count(accounts)).toBe(1)
    } finally {
      await context.close()
    }
  },
)
