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
    const { page } = await openPage(
      browser,
      env,
      '/settings/language?lang=ja',
      {
        cookie,
        context,
      },
    )
    await pageReady(page)
    const allowed = page
      .locator('#translation')
      .getByRole('switch', { name: '自分のスライドを自動翻訳する' })
    // The next press is taken once the answer is here.
    const answered = () =>
      expect.poll(() => allowed.getAttribute('aria-busy')).toBeNull()
    expect(await allowed.isChecked()).toBe(true)
    await allowed.click()
    await expect
      .poll(() => readTranslationAllowed(env.DB, OWNER_ID))
      .toBe(false)
    await answered()
    expect(await allowed.isChecked()).toBe(false)
    // Its words can be pressed as well.
    await page.getByText('自分のスライドを自動翻訳する').click()
    await expect.poll(() => readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
    await answered()
    expect(await allowed.isChecked()).toBe(true)
    // Until the answer it takes no other press: what it shows is what it sent.
    const answer = Promise.withResolvers<void>()
    let sent = 0
    await page.route('**/settings/translation', async (route) => {
      sent++
      await answer.promise
      await route.fallback()
    })
    await allowed.click()
    expect(await allowed.isChecked()).toBe(false)
    await allowed.click()
    expect(await allowed.isChecked()).toBe(false)
    expect(await allowed.getAttribute('aria-busy')).toBe('true')
    answer.resolve()
    await answered()
    expect(sent).toBe(1)
    expect(await allowed.isChecked()).toBe(false)
    expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(false)
    // And then the next.
    await allowed.click()
    await expect.poll(() => readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
    expect(await allowed.isChecked()).toBe(true)
  } finally {
    await context.close()
  }
})
