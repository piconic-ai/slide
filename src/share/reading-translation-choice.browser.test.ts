import { drizzle } from 'drizzle-orm/d1'
import type { Page, Request } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { READING_TRANSLATION_STABLE_MS } from './reading-translation'
import {
  english,
  firstScreen,
  openReading,
  original,
  readingTranslationTests,
  recorded,
  visibleHeading,
  waitTranslated,
  watchColumn,
} from './reading-translation-test-support'

const { seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)

const titles = {
  viewer: '原文で読む発表',
  fullscreen: '全画面で読む発表',
  automatic: '自動翻訳で読む発表',
}

beforeAll(async () => {
  for (const [slug, title] of Object.entries(titles))
    await seedSlides(slug, title, firstScreen.length)
})

async function chooseOriginal(page: Page, from: 'viewer' | 'fullscreen') {
  if (from === 'viewer') {
    await page
      .locator('[data-viewer-translation]')
      .getByRole('button', { name: 'Show original', exact: true })
      .click()
    return
  }
  // Enter phone fullscreen through the reading header with the clock paused.
  await page.locator('.viewer-vertical-trigger').click()
  await page.locator('.reading-header .reading-switch').click()
  const screen = page.locator('.fullscreen-screen')
  await screen.locator('.fullscreen-menu-button').click()
  await screen.getByRole('menuitem', { name: 'Show original' }).click()
}

async function openColumn(page: Page, from: keyof typeof titles) {
  if (from !== 'fullscreen') return openReading(page, firstScreen.length)
  await page.evaluate(watchColumn)
  const screen = page.locator('.fullscreen-screen')
  await screen.locator('.fullscreen-menu-button').click()
  await screen
    .getByRole('menuitem', { name: 'Switch to vertical reading' })
    .click()
  await expect
    .poll(() => page.locator('.reading-page').count())
    .toBe(firstScreen.length)
}

// A hold can be released between paints, including on a cached response.
function watchHolds() {
  const column = document.querySelector('.reading-pages')!
  const mark = 'data-translation-hold'
  let held = false
  const observer = new MutationObserver((records) => {
    if (
      column.querySelector('iframe.reading-frame[data-translation-hold]') ||
      records.some((record) => record.attributeName === mark)
    ) {
      held = true
      observer.disconnect()
    }
  })
  observer.observe(column, {
    subtree: true,
    childList: true,
    attributeFilter: [mark],
  })
  return () => held
}

async function checkOriginals(page: Page, title: string) {
  const samples = await recorded(page)
  for (const n of firstScreen) {
    const expected = original(title, n)
    expect(await visibleHeading(page, n)).toBe(expected)
    const rows = samples.filter((sample) => sample.n === n)
    expect(rows.some((row) => row.text === expected)).toBe(true)
    expect(rows.every((row) => row.opacity > 0)).toBe(true)
    expect(rows.some((row) => row.text && row.text !== expected)).toBe(false)
  }
}

async function read(from: keyof typeof titles) {
  await withReader(
    from,
    async (page, model) => {
      model.open()
      const heading = page.frameLocator('iframe#deck').locator('svg.current h1')
      await expect.poll(() => heading.textContent()).toBe(english(1))
      // Account for outstanding viewer and prefetch calls before opening the column.
      let before = -1
      await expect
        .poll(() => {
          const current = model.run.mock.calls.length
          const stable = current === before
          before = current
          return stable
        })
        .toBe(true)
      await page.clock.pauseAt(new Date(60_000))
      if (from !== 'automatic') {
        await chooseOriginal(page, from)
        await expect
          .poll(() => heading.textContent())
          .toBe(original(titles[from], 1))
      }
      const held = await page.evaluateHandle(watchHolds)
      const requests: Request[] = []
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          request.url().includes('/api/public/translations/')
        )
          requests.push(request)
      })
      await openColumn(page, from)
      for (const n of firstScreen)
        await page
          .frameLocator('.reading-frame')
          .nth(n - 1)
          .locator('svg.current h1')
          .waitFor({ state: 'attached' })
      await page.clock.runFor(READING_TRANSLATION_STABLE_MS)
      if (from === 'automatic') {
        await page.clock.resume()
        await waitTranslated(page, firstScreen)
        expect(model.run.mock.calls.length).toBeGreaterThan(before)
        return
      }
      // Let any POST triggered at the stability boundary reach the model.
      await Promise.all(requests.map((request) => request.response()))
      expect(model.run).toHaveBeenCalledTimes(before)
      expect(requests).toHaveLength(0)
      expect(await held.evaluate((wasHeld) => wasHeld())).toBe(false)
      await checkOriginals(page, titles[from])
    },
    true,
  )
}

test('F50-AC86: Given a translated viewer, When the reader chooses Show original and opens vertical reading, Then all frames show Japanese without holds or translation requests', () =>
  read('viewer'))

test('F50-AC86: Given a translated phone fullscreen, When the reader chooses Show original in the menu and switches to vertical reading, Then all frames show Japanese without holds or translation requests', () =>
  read('fullscreen'))

test('F50-AC86: Given a translated viewer, When the reader keeps automatic translation and opens vertical reading, Then the model translates the remaining page and all frames show English', () =>
  read('automatic'))
