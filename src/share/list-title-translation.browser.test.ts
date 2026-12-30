import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { OWNER_ID, seedPublic, TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
import {
  english,
  original,
  readingTranslationTests,
} from './test-reading-translation'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const url = TEST_ORIGIN + '/@owner?lang='
const endpoint = '**/api/public/translations/titles'
const cards = '.published .slide-list > li'
const notice = '.published [data-viewer-translation] .viewer-notice'
const count = 48
const HEIGHT = 844
const title = (n: number) =>
  original('冬の星空を観察するための天体望遠鏡の使い方', n)
const originals = Array.from({ length: count }, (_, i) => title(i + 1))

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  for (const [i, name] of originals.entries())
    await seedPublic(db, 'sky-' + (i + 1), count + 1 - i, name)
})

/** The words on each cover, and the name of the link that it is. */
const pairs = (page: Page) =>
  page
    .locator(cards)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('.deck-cover-name')?.textContent,
        row.querySelector('a.card-cover')?.getAttribute('aria-label'),
      ]),
    )

const positions = (page: Page) =>
  page.locator(cards).evaluateAll((rows) =>
    rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    }),
  )

async function scroll(page: Page, y: number) {
  await page.evaluate(async (top) => {
    window.scrollTo({ top, behavior: 'instant' })
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
  }, y)
}

/** No cover loads, so that each says its title in words. */
async function openProfile(page: Page, lang = 'en') {
  await page.setViewportSize({
    width: page.viewportSize()!.width,
    height: HEIGHT,
  })
  await page.route('**/covers/**', (route) => route.abort())
  const response = await page.goto(url + lang)
  await stylesApplied(page)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  return response!.text()
}

/**
 * Notes each frame in which the words of a cover on the screen cannot be seen, or are
 * not what the cover is called.
 */
function watchCovers(selector: string) {
  const seen = new Set<string>()
  Object.assign(window, { seen })
  function tick() {
    for (const name of document.querySelectorAll(
      selector +
        ' .deck-cover:has(> img[data-cover][hidden]) > .deck-cover-name',
    )) {
      const { top, bottom, width } = name.getBoundingClientRect()
      // One without a place of its own is not on the screen for another reason.
      if (width && (bottom <= 0 || top >= innerHeight)) continue
      const words = name.textContent
      if (words !== name.closest('a')!.getAttribute('aria-label'))
        seen.add('split: ' + words)
      const seenHere = { checkOpacity: true, checkVisibilityCSS: true }
      if (!words || !name.checkVisibility(seenHere)) seen.add('gone: ' + words)
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
const wrong = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])

const restored = [...originals, '123'].map((name) => [name, name])

for (const width of [390, 1280]) {
  test(`F21-AC71 F50-AC134 F50-AC136 F50-AC137 F50-AC140 F50-AC141 F50-AC292: Given a ${width}px profile whose covers do not load, When its titles come near and the reader then chooses the originals, Then the words and the names of the covers change together, there to read in every frame, each asked for once, and all come back`, () =>
    withReader('start', async (page, model) => {
      await page.setViewportSize({ width, height: HEIGHT })
      await page.addInitScript(watchCovers, cards)
      const asked: string[] = []
      await page.route(endpoint, async (route) => {
        const { items } = route.request().postDataJSON()
        asked.push(...items.map((item: { title: string }) => item.title))
        await route.fallback()
      })
      model.open()
      const html = await openProfile(page)
      // What is kept comes along, for the way to the slide alone (F53-AC18).
      const names = html
        .replace(/<!--.*?-->/g, '')
        .matchAll(/class="deck-cover-name"[^>]*>([^<]*)</g)
      expect(new Set([...names].map(([, name]) => name))).toEqual(
        new Set([...originals, '123']),
      )
      const tab = await page.title()
      const before = await positions(page)
      const near = (from: number) =>
        originals.filter(
          (_, i) =>
            before[i][1] < from + 2 * HEIGHT && before[i][1] > from - HEIGHT,
        )
      expect(near(0).length).toBeGreaterThan(1)
      expect(near(0).length).toBeLessThan(count)
      const seen = originals.filter((_, i) => before[i][1] < HEIGHT).length
      const translated = Array.from({ length: seen }, (_, i) => [
        english(i + 1),
        english(i + 1),
      ])
      await expect
        .poll(async () => (await pairs(page)).slice(0, seen))
        .toEqual(translated)
      const button = page.getByRole('button', { name: 'Show original' })
      await button.waitFor()
      expect(await page.locator(notice).count()).toBe(1)
      expect(await page.locator(notice).innerText()).toContain(
        'Auto-translated',
      )
      expect(await page.title()).toBe(tab)
      expect(await positions(page)).toEqual(before)
      // Those within a screen of what is seen, and no others. A title is due once its
      // cover has failed, so that they do not all fall into one request.
      await expect.poll(() => asked.toSorted()).toEqual(near(0).toSorted())

      const last = before[count - 1][1] - HEIGHT / 2
      await scroll(page, last)
      await expect
        .poll(async () => (await pairs(page))[count - 1])
        .toEqual([english(count), english(count)])
      expect(new Set(asked).size).toBe(asked.length)
      expect(await wrong(page)).toEqual([])

      await scroll(page, 0)
      await button.click()
      await expect.poll(() => pairs(page)).toEqual(restored)
      expect(await button.count()).toBe(0)
      expect(await positions(page)).toEqual(before)
      const total = asked.length
      await scroll(page, before[Math.floor(count / 2)][1])
      expect(await pairs(page)).toEqual(restored)
      expect(asked).toHaveLength(total)
    }))
}

test.each(['same language', 'author opt-out'])(
  'F50-AC135: Given %s, When scrolling the profile, Then no titles are requested',
  async (kind) => {
    const stopped = kind === 'author opt-out'
    if (stopped) await setTranslationAllowed(db, OWNER_ID, false, 1)
    try {
      await withReader('start', async (page, model, posts) => {
        model.open()
        await openProfile(page, stopped ? 'en' : 'ja')
        await scroll(page, (await positions(page))[count - 1][1])
        expect(await pairs(page)).toEqual(restored)
        expect(await page.locator(notice).count()).toBe(0)
        expect(
          posts.requests.filter((r) => r.url().endsWith('/titles')),
        ).toHaveLength(0)
      })
    } finally {
      if (stopped) await setTranslationAllowed(db, OWNER_ID, true, 2)
    }
  },
)

test('F50-AC292: Given titles that are asked for, When that fails, Then every original is there to be read all the while', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.addInitScript(watchCovers, cards)
    const gate = Promise.withResolvers<void>()
    await page.route(endpoint, async (route) => {
      await gate.promise
      await route.abort()
    })
    const asked = page.waitForRequest(endpoint)
    const failed = page.waitForEvent('requestfailed', (request) =>
      request.url().endsWith('/titles'),
    )
    await openProfile(page)
    await asked
    expect(await pairs(page)).toEqual(restored)
    gate.resolve()
    await failed
    await scroll(page, 1)
    expect(await pairs(page)).toEqual(restored)
    expect(await wrong(page)).toEqual([])
    expect(await page.locator(notice).isVisible()).toBe(false)
  }))
