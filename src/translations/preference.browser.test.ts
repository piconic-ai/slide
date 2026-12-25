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
  } finally {
    await context.close()
  }
})
