import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Browser } from 'playwright'
import { getPlatformProxy } from 'wrangler'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { signIn, seedPublic, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie: string

beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  cookie = await signIn(env)
  await seedPublic(platform.env.DB, 'talk', 1, 'Talk')
  browser = await openTestBrowser()
})

afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test.each(['ja', 'en'])(
  'Given an owner with scripts disabled in %s, When their deletion confirmation is wrong, Then the private error response links back to their editable deck',
  async (lang) => {
    const context = await browser.newContext({
      locale: lang,
      javaScriptEnabled: false,
    })
    try {
      const { page } = await openPage(
        browser,
        env,
        '/my/slides/talk?lang=' + lang,
        { context, cookie, lang },
      )
      expect(
        await page
          .getByRole('heading', { name: 'Talk', exact: true })
          .isVisible(),
      ).toBe(true)
      await page.locator('#delete-confirm').fill('other')
      const [res] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/my/slides/talk/delete')),
        page.locator('form[action="/my/slides/talk/delete"] button').click(),
      ])
      expect(res.status()).toBe(400)
      expect(await res.headerValue('cache-control')).toContain(
        'private, no-store',
      )
      await page.getByRole('main').locator('a[href="/my/slides/talk"]').click()
      expect(
        await page
          .getByRole('heading', { name: 'Talk', exact: true })
          .isVisible(),
      ).toBe(true)
    } finally {
      await context.close()
    }
  },
)
