import type { Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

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

test('Given the author’s settings, When copying the MCP URL, Then the clipboard and status show the result', async () => {
  const context = await browser.newContext({
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  try {
    const { page } = await openPage(browser, env, '/settings/agents?lang=en', {
      context,
      cookie,
    })
    const frame = page.locator('#agents')
    await frame.getByRole('button', { name: 'Copy', exact: true }).click()
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(`${TEST_ORIGIN}/mcp`)
    await expect
      .poll(() => frame.getByRole('status').textContent())
      .toBe('Copied')
  } finally {
    await context.close()
  }
})
