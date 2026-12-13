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

test('F50-AC30: Given an author on settings, When she stops translation and allows it again, Then the state, button and stored preference follow each change', async () => {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'Accept-Language': 'ja' },
  })
  try {
    const { page } = await openPage(browser, env, '/settings?lang=ja', {
      cookie,
      context,
    })
    await pageReady(page)
    const section = page.locator('#translation')
    const stop = section.getByRole('button', { name: '自動翻訳を止める' })
    const allow = section.getByRole('button', { name: '自動翻訳を許可する' })
    await stop.click()
    await section.getByText('止めている', { exact: true }).waitFor()
    expect(await allow.innerText()).toBe('許可する')
    expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(false)
    await allow.click()
    await section.getByText('許可している', { exact: true }).waitFor()
    expect(await stop.innerText()).toBe('止める')
    expect(await readTranslationAllowed(env.DB, OWNER_ID)).toBe(true)
  } finally {
    await context.close()
  }
})
