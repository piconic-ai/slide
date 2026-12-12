import { afterAll, beforeAll, expect, test } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { createStickyNote } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let cookie: string
let browser: Browser
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env, 'author')
  for (const [index, slug] of ['undo', 'expiry', 'leave'].entries()) {
    await seedPublic(env.DB, slug, 1, slug)
    await createStickyNote(env.DB, {
      id: slug,
      userId: OWNER_ID,
      deck: { deckId: slug, slug, title: slug, authorHandle: 'author' },
      input: { note: slug, page: index || null, color: 'green' },
      now: 123 + index,
    })
  }
  browser = await openTestBrowser(chromium)
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

function notes(page: Page, slug: string) {
  return page.evaluate(async (slug) => {
    const response = await fetch('/api/sticky-notes/author/' + slug)
    if (!response.ok) throw new Error('List notes: ' + response.status)
    const data = await response.json()
    if (
      !data ||
      typeof data !== 'object' ||
      !('notes' in data) ||
      !Array.isArray(data.notes)
    )
      throw new Error('Invalid note collection')
    return data.notes
  }, slug)
}

test.each(['undo', 'expiry', 'leave'])(
  'F48-AC69: deleting from the list then %s',
  async (slug) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 800 },
      locale: 'en-US',
    })
    try {
      const { page } = await openPage(
        browser,
        env,
        '/my/sticky-notes?arrange=slide',
        { context, cookie, lang: 'en', controlTime: true },
      )
      const entry = page
        .locator('.note-entry')
        .filter({ has: page.locator('button.note-memo', { hasText: slug }) })
      const group = page.locator('.note-group').filter({ has: entry })
      const order = () =>
        page.locator('.note-entry:visible button.note-memo').allTextContents()
      const before = await order()
      const original = await notes(page, slug)
      expect(original).toMatchObject([
        { id: slug, createdAt: expect.any(Number) },
      ])
      await entry.locator('button.note-memo').click()
      await entry.locator('.note-actions-trigger').click()
      const remove = entry.getByRole('menuitem', {
        name: /Delete note|付箋を削除/,
      })
      await entry
        .getByRole('menuitem', { name: /Copy text|テキストをコピー/ })
        .press('ArrowDown')
      expect(await remove.evaluate((el) => el === document.activeElement)).toBe(
        true,
      )
      await remove.press('Enter')
      const toast = page.locator('.note-undo-toast')
      await expect.poll(() => toast.isVisible()).toBe(true)
      const bounds = await toast.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
      expect(await toast.innerText()).toMatch(/Note deleted|付箋を削除しました/)
      expect(await group.isVisible()).toBe(false)
      expect(await entry.isVisible()).toBe(false)
      expect(await notes(page, slug)).toEqual(original)
      if (slug === 'undo') {
        await toast.getByRole('button', { name: /Undo|元に戻す/ }).click()
        expect(await order()).toEqual(before)
        expect(await group.isVisible()).toBe(true)
        expect(await notes(page, slug)).toEqual(original)
      } else {
        if (slug === 'expiry') await page.clock.fastForward(5000)
        // The harness answers requests through page.route, which cannot serve a
        // keepalive request that outlives the page, so the page-hide handler is
        // fired in place. A real navigation is checked against a running server.
        else
          await page.evaluate(() =>
            window.dispatchEvent(new PageTransitionEvent('pagehide')),
          )
        await expect.poll(() => notes(page, slug)).toEqual([])
      }
      expect(await toast.isVisible()).toBe(false)
    } finally {
      await context.close()
    }
  },
)
