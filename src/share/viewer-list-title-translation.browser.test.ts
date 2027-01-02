import { readOn, wordsAtOnce } from './test-slides-first'
import { translationMark } from './test-viewer-stream'
// Only the model is simulated. The viewer, fragments and title API use the app.
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Locator, Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { saveCitations } from '../citations/store'
import { accounts, citations, deployments } from '../db/schema'
import { OWNER_ID, seedPublic, TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { modelLines, readModelInput } from '../translations/test-model'
import {
  english,
  openReading,
  original,
  readingTranslationTests,
} from './test-reading-translation'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const orm = drizzle(db)
const cards = '[data-reader-lists] .citation-row'
const notice = '[data-reader-lists] [data-viewer-translation]'
const reply = { handle: 'owner', slug: 'reply', page: 0 }
const titles = ['Reply', 'Reply', 'Stopped', 'Sky', 'Sea']
const translated = titles.map((t) => (t === 'Stopped' ? t : '訳 ' + t))
let version: string

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  await seedSlides('talk', '日本語の発表', 1)
  const [talk] = await orm
    .select({ id: deployments.id })
    .from(deployments)
    .where(eq(deployments.deck_id, 'talk'))
  version = talk.id
  await orm
    .insert(accounts)
    .values({ user_id: '2', handle: 'bob', created_at: 1 })
  await setTranslationAllowed(db, '2', false, 1)
  for (const [i, title] of titles.slice(1).entries()) {
    const deckId = title.toLowerCase()
    const owner = title === 'Stopped' ? '2' : OWNER_ID
    const id = await seedPublic(db, deckId, 20 - i, title, owner)
    await saveCitations(db, id, [{ handle: 'owner', slug: 'talk', page: 0 }])
  }
})

const pairs = (page: Page) =>
  page
    .locator(cards)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('.citation-title')?.textContent,
        row.querySelector('.deck-cover-name')?.textContent,
      ]),
    )

const positions = (page: Page) =>
  page.locator(cards + ', ' + notice).evaluateAll(async (nodes) => {
    await document.fonts.ready
    await new Promise<number>(requestAnimationFrame)
    return nodes.map((node) => {
      const rect = node.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    })
  })

const expected = (names: string[]) => names.map((name) => [name, name])
const batch = (names: string[]) => ({
  target: 'ja',
  items: names
    .filter((name) => name !== 'Stopped')
    .map((title) => ({ title, handle: 'owner', slug: title.toLowerCase() })),
})

/** Stops the clock, for what the page does next to be looked at in its own time. */
async function stopClock(page: Page) {
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(new Date(60_000))
}

/** How much the words of some titles are seen, each by itself. */
const opacities = (titles: Locator) =>
  titles.evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node).opacity),
  )

test('F50-AC294: Given a delayed notice module, When the cards appear before hydration, Then the same reserved row shows the notice without moving the cards', async () => {
  await seedSlides('delayed', '日本語の資料', 1)
  const id = await seedPublic(db, 'stars', 70, original('星図', 7))
  await saveCitations(db, id, [{ handle: 'owner', slug: 'delayed', page: 0 }])
  await withReader('start', async (page, model) => {
    await page.setViewportSize({ width: 390, height: 2400 })
    const gate = Promise.withResolvers<void>()
    const module = '**/ListTitleTranslation.tsx-*.js'
    const requested = page.waitForRequest(module)
    await page.route(module, async (route) => {
      await gate.promise
      await route.fallback()
    })
    try {
      await page.goto(TEST_ORIGIN + '/@owner/delayed?lang=en', {
        waitUntil: 'commit',
      })
      await requested
      await stylesApplied(page)
      // BfScripts emits the notice before ViewerLists. Run the same list module
      // asynchronously so the blocked script cannot stall both islands.
      const url = await page
        .locator('script[src*="/ViewerLists.tsx-"]')
        .evaluate((script: HTMLScriptElement) => script.src)
      await page.addScriptTag({ type: 'module', url })
      await page.locator(cards).waitFor()
      const before = await positions(page)
      expect(await page.locator(notice).count()).toBe(1)
      const row = await page.locator(notice).elementHandle()
      expect(await row.evaluate((el) => el.textContent)).toBe('')
      gate.resolve()
      await page.locator(notice + ' button').waitFor({ state: 'attached' })
      expect(await positions(page)).toEqual(before)
      model.open()
      await page.locator(notice).getByRole('button').waitFor()
      expect(await row.evaluate((el) => el.isConnected)).toBe(true)
      expect(await pairs(page)).toEqual(expected([english(7)]))
      expect(await positions(page)).toEqual(before)
    } finally {
      gate.resolve()
    }
  })
})

for (const width of [390, 1280]) {
  test(`F50-AC269 F50-AC160 F50-AC294 F50-AC162 F50-AC292: Given Japanese slides with citations on both sides at ${width}px, When the lists load, refresh and return to original, Then the titles are there to read meanwhile, and each read uses one POST and one stable notice without enabling reading translation`, () =>
    withReader('start', async (page, model, posts) => {
      await saveCitations(db, version, [reply])
      // Keep all four groups in range so the batch never depends on scrolling.
      await page.setViewportSize({ width, height: 2400 })
      await page.route('**/covers/**', (route) => route.abort())
      model.open()
      model.run.mockImplementation(async (_model, input) => {
        const { pages } = readModelInput(input.messages)
        const content = modelLines(pages, 'en', (text) => '訳 ' + text)
        return { choices: [{ message: { content } }] }
      })
      const gates = [
        Promise.withResolvers<void>(),
        Promise.withResolvers<void>(),
      ]
      let index = 0
      await page.route('**/api/public/translations/titles', async (route) => {
        await gates[index++]?.promise
        await route.fallback()
      })
      const batches = () =>
        posts.requests
          .filter((r) => r.url().endsWith('/titles'))
          .map((r) => r.postDataJSON())
      const response = page.waitForResponse((r) =>
        r.url().includes('/api/viewer-lists/owner/talk'),
      )
      await stopClock(page)
      await page.addInitScript(wordsAtOnce)
      await page.goto(TEST_ORIGIN + '/@owner/talk?lang=ja')
      await stylesApplied(page)
      const { html } = await (await response).json()
      expect(html.match(/data-translation-slug/g)).toHaveLength(4)
      // Only for the way to its page it may say how a slide is called there.
      expect(html.replace(/<[^>]*>/g, '')).not.toContain('訳 ')
      expect(html).not.toContain('aria-label="訳 ')
      expect(html).toContain('Reply')
      await page.locator(notice).waitFor({ state: 'attached' })
      await page.clock.runFor(1)
      await expect.poll(batches).toEqual([batch(titles)])
      expect(await pairs(page)).toEqual(expected(titles))
      const row = page.locator(notice)
      expect(await row.count()).toBe(1)
      expect(await row.evaluate((el) => el.previousElementSibling?.id)).toBe(
        'cites',
      )
      const button = row.getByRole('button', { name: '原文を表示' })
      expect(await button.count()).toBe(0)
      const names = page.locator(
        cards +
          '[data-translation-slug] :is(.citation-title, .deck-cover-name)',
      )
      expect(await opacities(names)).toEqual(Array(8).fill('1'))
      await page.clock.resume()
      const before = await positions(page)
      gates[0].resolve()
      await button.waitFor()
      expect(await pairs(page)).toEqual(expected(translated))
      expect(await positions(page)).toEqual(before)
      // A phone asks for the covers alone that its rows show.
      await expect
        .poll(() =>
          page
            .locator(cards + ' .deck-cover > img[data-cover][hidden]')
            .count(),
        )
        .toBe(width > 760 ? titles.length : 3)
      const { root: main } = translationMark(page)
      expect(await main.count()).toBe(1)
      expect(await main.isVisible()).toBe(false)

      await orm.delete(citations).where(eq(citations.deployment_id, version))
      await page.locator('.viewer').dispatchEvent('viewer-lists-changed')
      await expect
        .poll(batches)
        .toEqual([batch(titles), batch(titles.slice(1))])
      expect(await pairs(page)).toEqual(expected(titles.slice(1)))
      expect(await button.count()).toBe(0)
      expect(await row.evaluate((el) => el.previousElementSibling?.id)).toBe(
        'cited-by',
      )
      const refreshed = await positions(page)
      gates[1].resolve()
      await button.waitFor()
      expect(await pairs(page)).toEqual(expected(translated.slice(1)))
      expect(await positions(page)).toEqual(refreshed)
      await button.click()
      await expect.poll(() => pairs(page)).toEqual(expected(titles.slice(1)))
      expect(await positions(page)).toEqual(refreshed)
      expect(await button.count()).toBe(0)
      const reading = page.getByRole('button', { name: '縦読み', exact: true })
      if (width > 760) {
        expect(await reading.count()).toBe(0)
        await page.setViewportSize({ width: 390, height: 844 })
        await page.evaluate(() => new Promise<number>(requestAnimationFrame))
      }
      await reading.click()
      await page.locator('.reading-page iframe.reading-frame').first().waitFor()
      expect(
        await page.locator('.reading-translation-button').isVisible(),
      ).toBe(false)
      expect(
        await page.locator('.reading-translation-notice').textContent(),
      ).toBe('')
      expect(batches()).toHaveLength(2)
    }))
}

test('F50-AC136 F50-AC292: Given eight citations in a short window, When the page scrolls to the last card, Then both of its titles are there to read until they are translated together', async () => {
  await seedSlides('eight', '123', 1)
  const [deck] = await orm
    .select({ id: deployments.id })
    .from(deployments)
    .where(eq(deployments.deck_id, 'eight'))
  const cites = []
  for (let n = 1; n <= 8; n++) {
    const slug = 'card-' + n
    const id = await seedPublic(db, slug, 100 + n, original('星空', n))
    if (n <= 4) cites.push({ handle: 'owner', slug, page: 0 })
    else
      await saveCitations(db, id, [{ handle: 'owner', slug: 'eight', page: 0 }])
  }
  await saveCitations(db, deck.id, cites)

  await withReader('start', async (page, model, posts) => {
    // A phone has each list in one row, which is near as a whole.
    await page.setViewportSize({ width: 800, height: 300 })
    await stopClock(page)
    await page.goto(TEST_ORIGIN + '/@owner/eight?lang=en')
    await stylesApplied(page)
    // The clock stands still, so nothing that waits for a frame would end.
    await page
      .locator('.viewer-lists-anchor')
      .evaluate((anchor) => anchor.scrollIntoView())
    const rows = page.locator('.slide-lists .citation-row')
    await expect.poll(() => rows.count()).toBe(8)
    await page.clock.runFor(1)
    const last = rows.last()
    expect(
      await last.evaluate(
        (el) => el.getBoundingClientRect().top > 2 * innerHeight,
      ),
    ).toBe(true)
    const slug = await last.getAttribute('data-translation-slug')
    expect(slug).toMatch(/^card-[5-8]$/)
    const requested = () =>
      posts.requests
        .filter((request) => request.url().endsWith('/titles'))
        .flatMap((request) => request.postDataJSON().items)
        .map((item) => item.slug)
    await expect.poll(() => requested().length).toBeGreaterThan(0)
    expect(requested()).not.toContain(slug)

    const own = (await pairs(page)).at(-1)
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    )
    expect(requested()).not.toContain(slug)
    await expect
      .poll(async () => {
        await page.clock.runFor(1)
        return requested()
      })
      .toContain(slug)
    const names = last.locator('.citation-title, .deck-cover-name')
    expect((await pairs(page)).at(-1)).toEqual(own)
    expect(await opacities(names)).toEqual(['1', '1'])
    model.open()
    const title = english(Number(slug!.slice(5)))
    await expect
      .poll(async () => (await pairs(page)).at(-1))
      .toEqual([title, title])
    expect(await opacities(names)).toEqual(['1', '1'])
  })
})

test('F50-AC162: Given a translated slide and citation, When the list selects original and vertical reading resumes automatic translation, Then both views follow the choice without a second title batch', async () => {
  const name = original('星の観察', 1)
  const moon = original('月の観察', 2)
  await seedSlides('sync', name, 1)
  await seedPublic(db, 'moon', 50, moon)
  const [sync] = await orm
    .select({ id: deployments.id })
    .from(deployments)
    .where(eq(deployments.deck_id, 'sync'))
  await saveCitations(db, sync.id, [{ handle: 'owner', slug: 'moon', page: 0 }])
  await withReader('sync', async (page, model, posts) => {
    model.open()
    await readOn(page)
    await page.locator('.viewer-lists-anchor').scrollIntoViewIfNeeded()
    const heading = page.frameLocator('iframe#deck').locator('svg.current h1')
    await expect.poll(() => heading.textContent()).toBe(english(1))
    await expect.poll(() => pairs(page)).toEqual(expected([english(2)]))
    await page
      .locator(notice)
      .getByRole('button', { name: 'Show original' })
      .click()
    await expect.poll(() => heading.textContent()).toBe(original(name, 1))
    expect(await pairs(page)).toEqual(expected([moon]))
    await openReading(page, 1)
    const toggle = page
      .locator('.reading-screen')
      .getByRole('button', { name: 'Automatic translation' })
    expect(await toggle.getAttribute('aria-pressed')).toBe('false')
    await toggle.click()
    await expect.poll(() => pairs(page)).toEqual(expected([english(2)]))
    await page.locator('.reading-back').click()
    await page.locator('.reading-screen').waitFor({ state: 'hidden' })
    await expect.poll(() => heading.textContent()).toBe(english(1))
    const batches = posts.requests.filter((r) => r.url().endsWith('/titles'))
    expect(batches).toHaveLength(1)
  })
})
