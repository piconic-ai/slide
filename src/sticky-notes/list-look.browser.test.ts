import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { getPlatformProxy } from 'wrangler'
import { openPage } from '../drops/test-browser'
import { applyMigrations } from '../db/test-migrations'
import { openTestBrowser } from '../test-open-browser'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { createStickyNote } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await seedPublic(env.DB, 'demo', 1, 'Demo')
  await createStickyNote(env.DB, {
    id: 'list-look',
    userId: OWNER_ID,
    deck: {
      deckId: 'demo',
      slug: 'demo',
      title: 'Demo',
      authorHandle: 'author',
    },
    input: { note: 'Question', page: null, color: 'green' },
    now: 123,
  })
  browser = await openTestBrowser(chromium)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

test('F48-AC58 F48-AC59: Given a list note, when editing and resizing, then its fold follows the color and its preview stacks on mobile', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  })
  try {
    const { page } = await openPage(browser, env, '/my/sticky-notes', {
      context,
      cookie,
    })
    const entry = page.locator('.note-entry')
    const image = entry.locator('.note-image')
    const memo = entry.locator('button.note-memo')
    const textarea = entry.locator('textarea')
    const border = () => entry.evaluate((el) => getComputedStyle(el).border)
    const fold = () =>
      entry.evaluate((el) => getComputedStyle(el, '::after').backgroundImage)
    const normal = await entry.evaluate((el) => {
      const probe = document.createElement('span')
      el.appendChild(probe)
      probe.style.color = 'var(--border)'
      const color = getComputedStyle(probe).color
      probe.remove()
      return color
    })
    const frame = await border()
    expect(frame).toBe('1px solid ' + normal)
    expect(
      await entry.evaluate((el) => getComputedStyle(el, '::after').width),
    ).toBe('20px')
    expect((await image.boundingBox())?.width).toBe(208)
    const green = await fold()
    await expect
      .poll(async () => {
        if (!(await textarea.isVisible())) await memo.press('Enter')
        return textarea.isVisible()
      })
      .toBe(true)
    expect(await border()).toBe(frame)
    expect(
      await textarea.evaluate((el) => [
        getComputedStyle(el).borderWidth,
        getComputedStyle(el).backgroundImage,
      ]),
    ).toEqual(['0px', 'none'])
    const radio = (value: string) =>
      entry.locator('input[value="' + value + '"]')
    expect(green).toContain(
      await radio('green').evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      ),
    )
    await radio('red').check()
    await expect
      .poll(fold)
      .toContain(
        await radio('red').evaluate(
          (el) => getComputedStyle(el).backgroundColor,
        ),
      )
    expect(await fold()).not.toBe(green)
    const close = entry.locator('.note-close')
    const box = (await entry.boundingBox())!
    const button = (await close.boundingBox())!
    expect(button.width).toBe(32)
    expect(button.height).toBe(32)
    for (const inset of [
      button.y - box.y,
      box.x + box.width - button.x - button.width,
    ]) {
      expect(inset).toBeGreaterThanOrEqual(6)
      expect(inset).toBeLessThanOrEqual(16)
    }
    for (const size of await close.evaluate((el) => {
      const hit = getComputedStyle(el, '::before')
      return [parseFloat(hit.width), parseFloat(hit.height)]
    }))
      expect(size).toBeGreaterThanOrEqual(44)
    await close.click()
    await expect.poll(() => memo.isVisible()).toBe(true)
    await page.setViewportSize({ width: 390, height: 800 })
    const contentWidth = await entry.evaluate(
      (el) =>
        el.clientWidth -
        parseFloat(getComputedStyle(el).paddingLeft) -
        parseFloat(getComputedStyle(el).paddingRight),
    )
    const preview = (await image.boundingBox())!
    expect(Math.abs(preview.width - contentWidth)).toBeLessThanOrEqual(1)
    expect((await memo.boundingBox())!.y).toBeGreaterThanOrEqual(
      preview.y + preview.height,
    )
    // Editing on a phone: the close button sits with the text, not on the image.
    await memo.click()
    await expect.poll(() => textarea.isVisible()).toBe(true)
    const phoneClose = (await close.boundingBox())!
    expect(phoneClose.y).toBeGreaterThanOrEqual(preview.y + preview.height)
  } finally {
    await context.close()
  }
})
