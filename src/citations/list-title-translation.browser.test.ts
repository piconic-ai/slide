import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { accounts, citations } from '../db/schema'
import { seedPublic, TEST_ORIGIN } from '../publication/test-support'
import {
  english,
  original,
  readingTranslationTests,
} from '../share/test-reading-translation'
import { stylesApplied } from '../test-page-ready'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const own = '観察日記'
const items = [
  { handle: 'bob', slug: 'sky', title: original('冬の星空の観察方法', 1) },
  {
    handle: 'carol',
    slug: 'sea',
    title: original('海辺の生き物の観察方法', 2),
  },
]

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  await seedPublic(db, 'diary', 1, own)
  for (const [i, item] of items.entries()) {
    const owner = String(i + 2)
    await drizzle(db)
      .insert(accounts)
      .values({ user_id: owner, handle: item.handle, created_at: 1 })
    const id = await seedPublic(db, item.slug, 10 - i, item.title, owner)
    await drizzle(db).insert(citations).values({
      deployment_id: id,
      target_handle: 'owner',
      target_slug: 'diary',
      target_page: 0,
    })
  }
})

const positions = (page: Page) =>
  page.locator('.citation-row, .citation-line').evaluateAll(async (nodes) => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    return nodes.map((node) => {
      const rect = node.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    })
  })

for (const width of [390, 1280]) {
  test(`F50-AC154: Given failed citation covers at ${width}px, When one POST translates the list and the reader chooses originals, Then one notice controls both titles without moving rows or changing quotations`, () =>
    withReader('start', async (page, model, posts) => {
      await page.setViewportSize({ width, height: 844 })
      await page.route('**/covers/**', (route) => route.abort())
      model.open()
      await page.clock.install({ time: 0 })
      await page.clock.pauseAt(new Date(60_000))
      // Pause CSS before hydration reads the elapsed hold time.
      await page.addInitScript(() => {
        const sheet = new CSSStyleSheet()
        sheet.replaceSync(
          '.citation-row :is(.citation-title, .deck-cover-name, .deck-cover) { animation-play-state: paused !important }',
        )
        document.adoptedStyleSheets.push(sheet)
      })
      const gate = Promise.withResolvers<void>()
      await page.route('**/api/public/translations/titles', async (route) => {
        await gate.promise
        await route.fallback()
      })
      await page.goto(TEST_ORIGIN + '/@owner/cited?lang=en')
      await stylesApplied(page)
      await page.clock.runFor(1)
      const batches = () =>
        posts.requests
          .filter((request) => request.url().endsWith('/titles'))
          .map((request) => request.postDataJSON())
      const failed = page.locator('.citation-cover img[data-cover][hidden]')
      const titles = page.locator(
        '.citation-title, .citation-cover .deck-cover-name',
      )
      const opacity = () =>
        titles.evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node).opacity),
        )
      const labels = () =>
        page
          .locator('a.citation-cover')
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute('aria-label')),
          )
      const originalLabels = items.map(({ title }) => title)
      const lines = page.locator('.citation-line')
      const notice = page.locator('.citations-list [data-viewer-translation]')
      const button = notice.getByRole('button', { name: 'Show original' })
      const originals = items.flatMap(({ title }) => [title, title])
      await expect.poll(batches).toEqual([{ target: 'en', items }])
      await expect.poll(() => failed.count()).toBe(2)
      const quotations = await lines.allTextContents()
      expect(quotations).toEqual(items.map(() => expect.stringContaining(own)))
      expect(await titles.allTextContents()).toEqual(originals)
      expect(await labels()).toEqual(originalLabels)
      expect(await opacity()).toEqual(['0', '0', '0', '0'])
      await page.clock.resume()
      const before = await positions(page)
      expect(await notice.count()).toBe(1)
      expect(await button.count()).toBe(0)
      gate.resolve()
      await button.waitFor()
      expect(await notice.innerText()).toContain('Auto-translated')
      await expect
        .poll(() => titles.allTextContents())
        .toEqual([english(1), english(1), english(2), english(2)])
      expect(await labels()).toEqual([english(1), english(2)])
      expect(await opacity()).toEqual(['1', '1', '1', '1'])
      expect(await lines.allTextContents()).toEqual(quotations)
      expect(await positions(page)).toEqual(before)
      await button.click()
      await expect.poll(() => titles.allTextContents()).toEqual(originals)
      expect(await labels()).toEqual(originalLabels)
      expect(await page.locator('.citation-title:focus').count()).toBe(1)
      expect(await button.count()).toBe(0)
      expect(await lines.allTextContents()).toEqual(quotations)
      expect(await positions(page)).toEqual(before)
      expect(batches()).toHaveLength(1)
    }))
}
