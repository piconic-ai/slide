import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { profiles } from '../db/schema'
import { openPage } from '../drops/test-browser'
import { signIn, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = drizzle(env.DB)
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env, 'owner', { name: 'Old name' })
})
afterAll(() => platform.dispose())

test('F28-AC36: Given a multiline bio, When an owner opens settings and submits an invalid profile without JavaScript, Then the textarea keeps the input and the saved profile stays intact', async () => {
  const original = 'First <line>\nSecond & last'
  await db.update(profiles).set({ bio: original })
  const browser = await openTestBrowser()
  const context = await browser.newContext({
    javaScriptEnabled: false,
    locale: 'en-US',
    viewport: { width: 390, height: 844 },
  })
  try {
    const { page } = await openPage(browser, env, '/settings/profile?lang=en', {
      cookie,
      context,
    })
    expect(await page.locator('html').getAttribute('lang')).toBe('en')
    const bio = page.locator('textarea[name="bio"]')
    expect(await bio.inputValue()).toBe(original)
    expect(
      await page.locator('#profile input[name="picture"]').isDisabled(),
    ).toBe(true)
    await page.locator('input[name="name"]').fill('   ')
    const typed = '\nEdited <line>\nSecond & last'
    await bio.fill(typed)
    const posted = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/settings/profile' &&
        r.request().method() === 'POST',
    )
    await page.locator('form.profile-form button[type="submit"]').click()
    expect((await posted).status()).toBe(400)
    expect(await bio.inputValue()).toBe(typed)
    expect(await page.locator('#profile-name-error').isVisible()).toBe(true)
    expect((await db.select().from(profiles).get())?.bio).toBe(original)
    await page.locator('input[name="name"]').fill('Updated')
    const saved = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/settings/profile' &&
        r.request().method() === 'POST',
    )
    await page.locator('form.profile-form button[type="submit"]').click()
    expect((await saved).status()).toBe(303)
    expect((await db.select().from(profiles).get())?.name).toBe('Updated')
  } finally {
    await browser.close()
  }
})
