import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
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
let other: string

/** Eleven days with a note on each, and three slides on the newest. */
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  other = await signIn(env, 'speaker', { id: INVITED_ID })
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
  // Another person's: two on slides that are gone, on a day of their own, and one
  // that can be opened.
  for (const [n, deckId] of ['gone', 'gone', 'one'].entries())
    await createStickyNote(env.DB, {
      id: `other-${n}`,
      userId: INVITED_ID,
      deck: { deckId, slug: deckId, title: 'Gone', authorHandle: 'nobody' },
      input: { note: `Memo ${n}`, page: n + 1, color: 'yellow' },
      now: newest - (deckId === 'gone' ? 2 * DAY : 0),
    })
  browser = await openTestBrowser(chromium)
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const days = (page: Page) => page.locator('.day').count()
const address = (page: Page) => page.evaluate(() => location.search)

test('F54-AC22, F54-AC5, F54-AC12, F54-AC13, F54-AC17: Given eleven days of notes on a phone, When a memo is pressed, the rest is asked for and a slide is opened, Then the marker stays, the day comes under the others, the notes on the slide are shown, and the way back leads to the same place', async () => {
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
    // F03-AC300: the page has not changed, so a ring says where that is.
    expect(
      await page.evaluate(
        () => getComputedStyle(document.activeElement!).outlineStyle,
      ),
    ).toBe('solid')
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
    // Not the words under the slides, which are what else comes first.
    const chosen = page.locator('[role="tab"][aria-selected="true"]')
    await expect.poll(() => chosen.allInnerTexts()).toEqual(['付箋'])
    expect(await page.locator('.papers > li').first().isVisible()).toBe(true)
    await page.goBack()
    await expect.poll(() => days(page)).toBe(11)
    await expect.poll(place).toBe(before)
    expect(await pressed()).toBe('true')
    // Notes that are put away come out for the page that asks for them (F54-AC5), in
    // whatever tab, and the next time that opens with the words.
    await page.evaluate(() => localStorage.setItem('notes-away', ''))
    const { page: beside } = await openPage(
      browser,
      env,
      (await last.getAttribute('href'))!,
      { context, cookie },
    )
    const inTab = beside.locator('[role="tab"][aria-selected="true"]')
    await expect.poll(() => inTab.allInnerTexts()).toEqual(['付箋'])
    const kept = beside.evaluate(() => localStorage.getItem('notes-away'))
    expect(await kept).toBeNull()
    expect(new URL(beside.url()).hash).toBe('')
    await beside.reload()
    await expect.poll(() => inTab.allInnerTexts()).toEqual(['概要'])
  } finally {
    await context.close()
  }
}, 60_000)

test('F54-AC14: Given two notes on slides that are gone, When both are deleted from their menus and then brought back, Then the menu stands over the page by its button, their day goes with the last and comes back, and what is not brought back stays away', async () => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 640 },
  })
  try {
    const { page } = await openPage(browser, env, '/my/activity?kind=notes', {
      context,
      cookie: other,
    })
    const buttons = page.getByRole('button', { name: '付箋の操作' })
    const menu = page.locator('.dropdown-menu:popover-open')
    const focused = () =>
      page.evaluate(() => document.activeElement?.textContent)
    expect(await buttons.count()).toBe(2)
    await buttons.last().scrollIntoViewIfNeeded()
    await buttons.last().click()
    await expect.poll(focused).toBe('コピー')
    const [box, by] = [
      (await menu.boundingBox())!,
      (await buttons.last().boundingBox())!,
    ]
    expect(Math.round(box.x + box.width)).toBe(Math.round(by.x + by.width))
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(640)
    await page.keyboard.press('End')
    expect(await focused()).toBe('削除')
    await page.keyboard.press('Escape')
    expect(await menu.count()).toBe(0)
    await expect.poll(focused).toBe('⋯')

    // One of the two: where notes are counted, it is counted out until it is back.
    const show = async (kind: string) =>
      page.getByRole('link', { name: kind, exact: true }).click()
    const counted = page.locator('.day-slide:has(.day-gone) .day-count')
    await buttons.first().click()
    await page.getByRole('menuitem', { name: '削除' }).click()
    await show('すべて')
    await expect.poll(() => counted.textContent()).toBe('付箋 1 枚')
    expect(await counted.locator('i:visible').count()).toBe(1)
    await page.getByRole('button', { name: '元に戻す' }).click()
    await expect.poll(() => counted.textContent()).toBe('付箋 2 枚')
    expect(await counted.locator('i:visible').count()).toBe(2)
    await show('付箋')
    await expect.poll(() => buttons.count()).toBe(2)

    const day = page.locator('.day').last()
    const deleted = page.waitForResponse(
      (answer) => answer.request().method() === 'DELETE' && answer.ok(),
    )
    for (let left = 2; left > 0; left--) {
      expect(await day.isVisible()).toBe(true)
      await buttons.first().click()
      await page.getByRole('menuitem', { name: '削除' }).click()
      await expect.poll(() => buttons.count()).toBe(left - 1)
    }
    expect(await day.isVisible()).toBe(false)
    expect(await page.locator('.activity-none').isVisible()).toBe(false)
    // On from the day that is left.
    expect(await page.locator('.day h2:focus').count()).toBe(1)
    await page.getByRole('button', { name: '元に戻す' }).click()
    await expect.poll(() => day.isVisible()).toBe(true)
    expect(await buttons.count()).toBe(1)
    // The time to bring the other one back is over.
    await deleted
    await page.goto(TEST_ORIGIN + '/my/activity?q=Memo+1')
    await expect.poll(() => buttons.count()).toBe(1)
    // The one that was brought back is the last that the words find.
    await buttons.click()
    await page.getByRole('menuitem', { name: '削除' }).click()
    await expect
      .poll(() => page.locator('.activity').innerText())
      .toContain('「Memo 1」を含むものはありません。')
    expect(await page.locator('.day:visible').count()).toBe(0)
    // Nor is it seen under another kind, until it is brought back.
    await show('付箋')
    await page.waitForURL(/kind=notes/)
    await expect.poll(() => page.locator('.day:visible').count()).toBe(0)
    await page.getByRole('button', { name: '元に戻す' }).click()
    await expect.poll(() => buttons.count()).toBe(1)
  } finally {
    await context.close()
  }
}, 60_000)
