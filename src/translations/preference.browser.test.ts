import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import type { Browser } from 'playwright'
import { pageReady } from '../test-page-ready'
import { openTestBrowser } from '../test-open-browser'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { OWNER_ID, signIn, testEnv } from '../publication/test-support'
import { readTranslationAllowed } from './author-setting-store'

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

test('F50-AC30: Given an author on settings, When she stops translation and allows it again, Then the switch and the stored preference follow each press', async () => {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'Accept-Language': 'ja' },
  })
  try {
    const { page } = await openPage(browser, env, '/settings?lang=ja', {
      cookie,
      context,
    })
    await pageReady(page)
    const allowed = page
      .locator('#translation')
      .getByRole('switch', { name: '自分のスライドを自動翻訳する' })
    expect(await allowed.isChecked()).toBe(true)
    await allowed.click()
    await expect
      .poll(() => readTranslationAllowed(env.DB, OWNER_ID))
      .toBe(false)
    expect(await allowed.isChecked()).toBe(false)
    // Its words can be pressed as well.
    await page.getByText('自分のスライドを自動翻訳する').click()
    await expect.poll(() => readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
    expect(await allowed.isChecked()).toBe(true)
    // Off and on again before the first answer: both are sent, in that order.
    const sent: (string | null)[] = []
    let first = Promise.withResolvers<void>()
    await page.route('**/settings/translation', async (route) => {
      sent.push(
        /name="allowed"\s+([01])/.exec(route.request().postData() ?? '')?.[1] ??
          null,
      )
      if (sent.length === 1) await first.promise
      await route.fallback()
    })
    await allowed.click()
    await expect.poll(() => sent).toEqual(['0'])
    await allowed.click()
    expect(await allowed.isChecked()).toBe(true)
    first.resolve()
    await expect.poll(() => sent).toEqual(['0', '1'])
    await expect.poll(() => readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
    expect(await allowed.isChecked()).toBe(true)
    // The same, but the page is left while the first answer is awaited. A
    // request that outlives its page is not seen here, so the event is given.
    sent.length = 0
    first = Promise.withResolvers<void>()
    await allowed.click()
    await expect.poll(() => sent).toEqual(['0'])
    await allowed.click()
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent('pagehide')),
    )
    await expect.poll(() => sent).toEqual(['0', '1'])
    const answered = page.waitForResponse('**/settings/translation')
    first.resolve()
    await answered
  } finally {
    await context.close()
  }
})
