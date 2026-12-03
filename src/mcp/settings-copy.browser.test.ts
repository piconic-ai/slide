import type { Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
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
    const { page } = await openPage(browser, env, '/settings?lang=en', {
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

test('Given a clipboard refusal, When the author stays or leaves, Then only the current settings may select the URL', async () => {
  const context = await browser.newContext()
  try {
    const { page } = await openPage(browser, env, '/settings?lang=en', {
      context,
      cookie,
    })
    const frame = page.locator('#agents')
    const copy = frame.getByRole('button', { name: 'Copy', exact: true })
    const input = frame.getByLabel('MCP server URL')
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        value: () =>
          new Promise((_, reject) => {
            document.addEventListener(
              'refuse-copy',
              () => reject(new Error('refused')),
              { once: true },
            )
          }),
      })
    })
    await copy.click()
    await page.evaluate(() => document.dispatchEvent(new Event('refuse-copy')))
    await expect
      .poll(() =>
        input.evaluate((el) => {
          const field = el as HTMLInputElement
          return (
            document.activeElement === field &&
            field.selectionStart === 0 &&
            field.selectionEnd === field.value.length
          )
        }),
      )
      .toBe(true)
    await copy.click()
    await page.evaluate(() => {
      window.dispatchEvent(new Event('pagehide'))
      document.dispatchEvent(new Event('refuse-copy'))
    })
    expect(await input.evaluate((el) => document.activeElement === el)).toBe(
      false,
    )
  } finally {
    await context.close()
  }
})

test('Given JavaScript is off, When an author opens settings, Then the labelled server URL is available for manual copying', async () => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  try {
    const { page } = await openPage(browser, env, '/settings?lang=ja', {
      context,
      cookie,
    })
    const frame = page.locator('#agents')
    expect(await frame.getByLabel('MCP サーバーの URL').inputValue()).toBe(
      `${TEST_ORIGIN}/mcp`,
    )
    expect(
      await frame.getByRole('button', { name: 'コピー', exact: true }).count(),
    ).toBe(0)
  } finally {
    await context.close()
  }
})
