import type { Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import { seedPublic, signIn, testEnv } from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { pageReady, stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie = ''
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  browser = await openTestBrowser()
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test.each([true, false])(
  'F52-AC2, F52-AC6, F52-AC10, F52-AC16: Given the colours of a slide in a browser with scripts: %s, When its author chooses by hand or by the keyboard, Then it is saved, at once or with the button that is there without scripts',
  async (scripts) => {
    await env.DB.prepare("UPDATE decks SET colours = 'grape'").run()
    const saved = () =>
      env.DB.prepare('SELECT colours FROM decks').first<string>('colours')
    const context = await browser.newContext({
      locale: 'en',
      javaScriptEnabled: scripts,
    })
    let start = () => {}
    const started = new Promise<void>((resolve) => (start = resolve))
    try {
      const { page } = await openPage(browser, env, '/my/slides/talk', {
        context,
        cookie,
        followNavigation: true,
        waitUntil: 'commit',
        hold: (_method, path) =>
          path.includes('/SlideColourChoice') ? started : undefined,
      })
      const frame = page.locator('#colours')
      const option = (name: string) => frame.getByRole('radio', { name })
      const button = frame.getByRole('button', { name: 'Save' })
      await stylesApplied(page)
      const summary = frame.locator('summary')
      expect(await summary.innerText()).toContain('Grape')
      await summary.click()
      // As many to a row as there is room for, and no name over the next.
      for (const [width, columns] of [
        [320, 3],
        [961, 2],
        [1280, 4],
      ] as const) {
        await page.setViewportSize({ width, height: 800 })
        const names = await frame
          .locator('.colour-name')
          .evaluateAll((all) =>
            all.map((name) => name.getBoundingClientRect().toJSON() as DOMRect),
          )
        for (let first = 0; first < names.length; first += columns) {
          const row = names.slice(first, first + columns)
          expect(new Set(row.map(({ top }) => Math.round(top))).size).toBe(1)
          for (const [n, next] of row.slice(1).entries())
            expect(next.left).toBeGreaterThan(row[n]!.right)
        }
        expect(names[columns]!.top).toBeGreaterThan(names[0]!.bottom)
      }
      if (scripts) {
        // The script of the choices is on its way, and may never come.
        await option('Ramune').click()
        expect(await button.isVisible()).toBe(false)
        await frame.evaluate((element) =>
          element
            .getAnimations({ subtree: true })
            .forEach((animation) => animation.finish()),
        )
        expect(await button.isVisible()).toBe(true)
        expect(await saved()).toBe('grape')
        // What was pressed before it came is saved with it.
        start()
        await pageReady(page)
        await expect.poll(saved).toBe('ramune')
        await option('Grape').click()
        await expect.poll(saved).toBe('grape')
      }
      expect(await option('Grape').isChecked()).toBe(true)
      await option('Grape').focus()
      await page.keyboard.press('ArrowRight')
      expect(await option('Strawberry milk').isChecked()).toBe(true)
      expect(await button.isVisible()).toBe(!scripts)
      if (!scripts) await button.click()
      await expect.poll(saved).toBe('strawberry-milk')
      expect(await option('Strawberry milk').isChecked()).toBe(true)
      await expect.poll(() => summary.innerText()).toContain('Strawberry milk')
      if (!scripts) return

      // What could not be saved is not left standing, and can be tried again.
      await page.route('**/colours', (route) => route.abort())
      await option('Matcha').click()
      await frame.getByRole('alert').waitFor()
      expect(await option('Strawberry milk').isChecked()).toBe(true)
      expect(await saved()).toBe('strawberry-milk')
      await page.unroute('**/colours')
      await option('Matcha').click()
      await expect.poll(saved).toBe('matcha')
      expect(await option('Matcha').isChecked()).toBe(true)
      expect(await frame.getByRole('alert').count()).toBe(0)
    } finally {
      start()
      await context.close()
    }
  },
)
