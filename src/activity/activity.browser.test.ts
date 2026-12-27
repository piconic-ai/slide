import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { createStickyNote } from '../sticky-notes/store'
import { openTestBrowser } from '../test-open-browser'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const DAY = 24 * 60 * 60
let browser: Browser
let cookie: string

/** Eleven days with a note on each, and three slides on the newest. */
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await signIn(env, 'speaker', { id: INVITED_ID })
  const newest = Math.floor(Date.now() / 1000)
  for (const [n, deckId] of ['one', 'two', 'three'].entries())
    await seedPublic(env.DB, deckId, n + 1, `Slides ${deckId}`, INVITED_ID)
  const note = (deckId: string, page: number, ago: number, text: string) =>
    createStickyNote(env.DB, {
      id: `${deckId}-${page}`,
      userId: OWNER_ID,
      deck: { deckId, slug: deckId, title: deckId, authorHandle: 'speaker' },
      input: { note: text, page, color: 'yellow' },
      now: newest - ago,
    })
  for (let day = 0; day < 11; day++)
    await note(
      'one',
      day + 1,
      day * DAY,
      `Day ${day} ago. ${'Words '.repeat(12)}`,
    )
  await note('two', 1, 0, '')
  await note('three', 1, 0, 'ひとこと')
  browser = await openTestBrowser(chromium)
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const days = (page: Page) => page.locator('.day').count()
const address = (page: Page) => page.evaluate(() => location.search)

test('F54-AC10, F54-AC12, F54-AC13, F54-AC17: Given eleven days of notes on a phone, When a memo is pressed, the rest is asked for and a slide is opened, Then the marker stays, the day comes under the others, and the way back leads to the same place', async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 800 },
    reducedMotion: 'reduce',
  })
  try {
    const { page } = await openPage(browser, env, '/my/activity?kind=notes', {
      context,
      cookie,
    })
    // The row of kinds is longer than the screen, and nothing else is.
    for (const width of [320, 390, 800, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width)
    }
    await page.setViewportSize({ width: 390, height: 800 })
    // The search takes the place of the heading, and gives it back.
    const glass = page.getByRole('button', { name: '付箋・題名・名前で探す' })
    await glass.press('Enter')
    await page.keyboard.type('ひと')
    expect(await page.getByRole('searchbox').inputValue()).toBe('ひと')
    await page.getByRole('link', { name: '検索を閉じる' }).click()
    expect(await page.getByRole('heading', { level: 1 }).isVisible()).toBe(true)
    expect(await address(page)).toBe('?kind=notes')
    const memo = page.getByRole('button', { name: 'ひとこと' })
    const pressed = () => memo.getAttribute('aria-pressed')
    const saved = page.waitForResponse(
      (answer) => answer.request().method() === 'PATCH',
    )
    await memo.click()
    expect(await pressed()).toBe('true')
    expect((await saved).ok()).toBe(true)

    expect(await days(page)).toBe(10)
    await page.getByRole('button', { name: 'もっと見る' }).press('Enter')
    await expect.poll(() => days(page)).toBe(11)
    // The button is gone with the last day, whose date is where one goes on from.
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.activeElement?.matches('.day:last-child h2'),
        ),
      )
      .toBe(true)
    await expect.poll(() => address(page)).toBe('?kind=notes&days=11')
    const last = page.locator('.day').last().locator('a.slide')
    // What came later is as alive as what came first.
    const memoOfLast = page.locator('.day').last().locator('.day-memo button')
    await memoOfLast.click()
    expect(await memoOfLast.getAttribute('aria-pressed')).toBe('true')
    const place = () => page.evaluate(() => Math.round(scrollY))
    await last.scrollIntoViewIfNeeded()
    const before = await place()
    expect(before).toBeGreaterThan(800)
    await last.click()
    await page.locator('iframe#deck').waitFor()
    expect(new URL(page.url()).pathname).toBe('/@speaker/one/11')
    await page.goBack()
    await expect.poll(() => days(page)).toBe(11)
    await expect.poll(place).toBe(before)
    expect(await pressed()).toBe('true')
  } finally {
    await context.close()
  }
}, 60_000)
