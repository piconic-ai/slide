import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import {
  signIn,
  seedPublic,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'
import { readViewerNotes } from '../sticky-notes/viewer-list'
import { createStickyNote } from '../sticky-notes/store'
import { openTestBrowser } from '../test-open-browser'
import { handwritten, serve, store } from './test-page-nav-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const limiter = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  VIEWER_RATE_LIMITER: limiter,
  CONTENT_RATE_LIMITER: limiter,
} as unknown as Env
let browser: Browser
let reader: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  reader = await signIn(env, 'reader', { id: 'reader' })
  for (const slug of ['mobile', 'desktop', 'leave', 'end']) {
    const id = await seedPublic(env.DB, slug, 1, slug)
    await store(env, id, 'index.html', Buffer.from(handwritten))
    await createStickyNote(env.DB, {
      id: slug,
      userId: 'reader',
      deck: { deckId: slug, slug, title: slug, authorHandle: 'owner' },
      input: {
        page: slug === 'end' ? 24 : 3,
        note: 'Original',
        color: 'green',
      },
      now: 123,
    })
  }
  browser = await openTestBrowser(
    { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'] ??
      chromium,
  )
}, 60000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function withPage(
  slug: string,
  width: number,
  run: (page: Page) => Promise<void>,
) {
  const page = await browser.newPage({
    locale: 'en',
    viewport: { width, height: 844 },
  })
  try {
    await page.route('**/*', (route) => serve(route, env, reader))
    await page.clock.install()
    await page.goto(
      TEST_ORIGIN +
        '/@owner/' +
        slug +
        '/' +
        (slug === 'end' ? 24 : 3) +
        '?lang=en',
    )
    await run(page)
  } finally {
    await page.close()
  }
}

function notes(page: Page, slug: string) {
  return page
    .evaluate(async (slug) => {
      const response = await fetch('/api/sticky-notes/owner/' + slug)
      if (!response.ok) throw new Error(String(response.status))
      return response.json()
    }, slug)
    .then(readViewerNotes)
}
async function remove(card: Locator) {
  await card.locator('.note-actions-trigger').click()
  await card.getByRole('menuitem', { name: 'Delete note' }).click()
}
test.each([
  ['mobile', 390],
  ['desktop', 1280],
] as const)(
  'F48-AC91: dialog delete, undo and expiry at %s width',
  async (slug, width) => {
    await withPage(slug, width, async (page) => {
      const trigger = page.locator('.sticky-trigger')
      const tab = page.locator('.viewer-seek-tab')
      const beside = page.locator('.papers > li')
      const dialog = page.locator('.sticky-dialog')
      const toast = page.locator('.note-undo-toast')
      const original = await notes(page, slug)
      expect(original).toMatchObject([
        { id: slug, createdAt: expect.any(Number) },
      ])
      await trigger.click()
      await remove(dialog)
      await dialog.waitFor({ state: 'hidden' })
      await tab.waitFor({ state: 'hidden' })
      expect(await beside.count()).toBe(0)
      await toast.waitFor()
      const box = await toast.boundingBox()
      expect(box!.x).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width).toBeLessThanOrEqual(width)
      await toast.getByRole('button', { name: 'Undo' }).click()
      await tab.waitFor()
      expect(await beside.locator('.marker').innerText()).toBe('Original')
      expect(await dialog.isVisible()).toBe(false)
      expect(await notes(page, slug)).toEqual(original)
      await trigger.click()
      await remove(dialog)
      await page.clock.fastForward(5000)
      await expect.poll(() => notes(page, slug)).toEqual([])
      expect(await tab.isVisible()).toBe(false)
    })
  },
)
test('F48-AC91: pagehide commits a pending dialog deletion', async () => {
  await withPage('leave', 1280, async (page) => {
    await page.locator('.sticky-trigger').click()
    await remove(page.locator('.sticky-dialog'))
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent('pagehide')),
    )
    await expect.poll(() => notes(page, 'leave')).toEqual([])
  })
})
test('F48-AC66/69: end card stays open, restores the original and creates a new note after immediate typing', async () => {
  await withPage('end', 390, async (page) => {
    const card = page.locator('.end-card')
    const memo = card.locator('textarea:not([disabled])')
    const original = await notes(page, 'end')
    await memo.waitFor()
    await remove(card)
    expect(await memo.inputValue()).toBe('')
    expect(await card.isVisible()).toBe(true)
    expect(await card.locator('.note-card').getAttribute('data-color')).toBe(
      'yellow',
    )
    await page
      .locator('.note-undo-toast')
      .getByRole('button', { name: 'Undo' })
      .click()
    expect(await memo.inputValue()).toBe('Original')
    expect(await card.locator('.note-card').getAttribute('data-color')).toBe(
      'green',
    )
    expect(await notes(page, 'end')).toEqual(original)
    await remove(card)
    await memo.fill('Replacement')
    await page.clock.fastForward(701)
    await expect
      .poll(() => notes(page, 'end'))
      .toMatchObject([{ note: 'Replacement', color: 'yellow', page: 24 }])
    expect((await notes(page, 'end'))[0].id).not.toBe(original[0].id)
  })
})
