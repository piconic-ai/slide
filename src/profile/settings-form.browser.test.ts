import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { profileLinks, profiles } from '../db/schema'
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
    await page.locator('#name > summary').click()
    await page.locator('input[name="name"]').fill('   ')
    await page.locator('#bio > summary').click()
    const typed = '\nEdited <line>\nSecond & last'
    await bio.fill(typed)
    const posted = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/settings/profile' &&
        r.request().method() === 'POST',
    )
    await page
      .locator('form.profile-form details[open] button[type="submit"]')
      .click()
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
    await page
      .locator('form.profile-form details[open] button[type="submit"]')
      .click()
    expect((await saved).status()).toBe(303)
    expect((await db.select().from(profiles).get())?.name).toBe('Updated')
  } finally {
    await browser.close()
  }
})

test('F28-AC129: Given a saved profile, When an owner writes in two lines, unticks Gravatar in another and chooses a picture, Then each line says that it is not saved, no picture is sent before that, the tick can be given up, and one press saves the rest', async () => {
  await db.update(profiles).set({ name: 'Yuzu', bio: 'Old', use_gravatar: 1 })
  const browser = await openTestBrowser()
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 390, height: 844 },
  })
  try {
    const { page } = await openPage(browser, env, '/settings/profile?lang=en', {
      cookie,
      context,
    })
    const line = (id: string) => page.locator('#' + id)
    const says = (id: string) =>
      line(id).locator('.edit-item-value').innerText()
    const pictures: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/settings/picture')
        pictures.push(request.method())
    })
    // The script shows the button that gives a line up.
    await line('bio').locator('[data-give-up]:not([hidden])').waitFor({
      state: 'attached',
    })
    await line('bio').locator('summary').click()
    // It is ready to be written in, with nothing else pressed.
    await page.keyboard.type(' and new')
    await line('links').locator('summary').click()
    expect(await line('bio').getAttribute('open')).toBe(null)
    await page.keyboard.type('https://github.com/yuzu')
    await page.keyboard.press('Tab')
    await page.keyboard.type('https://bsky.app/profile/yuzu')
    await line('picture').locator('summary').click()
    expect([await says('bio'), await says('links')]).toEqual([
      'Not saved',
      'Not saved',
    ])
    await page.getByLabel('Use my Gravatar picture').click()

    await page.getByLabel('Choose an image').setInputFiles({
      name: 'face.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    })
    const told = page.locator('[data-not-saved]').filter({ visible: true })
    await told.waitFor()
    expect(await told.innerText()).toBe(
      'Not saved yet. Save it or cancel it first.',
    )
    expect(pictures).toEqual([])

    // It is told where the page is held up first: in the line of the picture itself.
    expect(await line('picture').getAttribute('open')).not.toBe(null)
    await line('picture').getByRole('button', { name: 'Cancel' }).click()
    expect(await line('picture').getAttribute('open')).toBe(null)
    expect(await says('picture')).not.toContain('Not saved')
    await line('name').locator('summary').click()
    const saved = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/settings/profile' &&
        r.request().method() === 'POST',
    )
    await line('name').getByRole('button', { name: 'Save' }).click()
    expect((await saved).status()).toBe(303)
    expect(await db.select().from(profiles).get()).toMatchObject({
      name: 'Yuzu',
      bio: 'Old and new',
      use_gravatar: 1,
    })
    const links = await db.select().from(profileLinks)
    expect(links.map(({ url }) => url)).toEqual([
      'https://github.com/yuzu',
      'https://bsky.app/profile/yuzu',
    ])
  } finally {
    await browser.close()
  }
}, 30000)
