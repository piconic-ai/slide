// Only the model is simulated. The viewer, fragments and title API use the app.
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { saveCitations } from '../citations/store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { accounts, citations, deployments } from '../db/schema'
import { OWNER_ID, seedPublic, TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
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
const event = 'https://kanagawapm.connpass.com/event/1/'
const cards = '[data-reader-lists] .deck-card'
const notice = '[data-reader-lists] [data-viewer-translation]'
const reply = { handle: 'owner', slug: 'reply', page: 0 }
const titles = ['Reply', 'Reply', 'Stopped', 'Sky', 'Sea', 'Forest']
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
  await seedCommunity(db, {
    id: 7,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
  })
  await seedTalkLink(db, { deckId: 'talk', url: event })
  for (const [i, title] of titles.slice(1).entries()) {
    const deckId = title.toLowerCase()
    const owner = title === 'Stopped' ? '2' : OWNER_ID
    const id = await seedPublic(db, deckId, 20 - i, title, owner)
    if (title === 'Reply')
      await saveCitations(db, id, [{ handle: 'owner', slug: 'talk', page: 0 }])
    await seedTalkLink(db, {
      deckId,
      owner,
      url: title === 'Forest' ? event.replace('/1/', '/2/') : event,
    })
  }
})

const pairs = (page: Page) =>
  page
    .locator(cards)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('.deck-name')?.textContent,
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

for (const width of [390, 1280]) {
  test(`F50-AC159 F50-AC160 F50-AC161 F50-AC162: Given Japanese slides and four lists at ${width}px, When the lists load, refresh and return to original, Then each read uses one POST and one stable notice without enabling reading translation`, () =>
    withReader('start', async (page, model, posts) => {
      await saveCitations(db, version, [reply])
      // Keep all four groups in range so the batch never depends on scrolling.
      await page.setViewportSize({ width, height: 2400 })
      await page.route('**/covers/**', (route) => route.abort())
      model.open()
      model.run.mockImplementation(async (_model, input) => {
        const user = input.messages.find((message) => message.role === 'user')!
        const { texts } = JSON.parse(user.content) as { texts: string[] }
        const content = JSON.stringify({
          source: 'en',
          texts: texts.map((text) => '訳 ' + text),
        })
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
      await page.goto(TEST_ORIGIN + '/@owner/talk?lang=ja')
      await stylesApplied(page)
      const { html } = await (await response).json()
      expect(html.match(/data-translation-hold/g)).toHaveLength(5)
      expect(html).not.toContain('訳 ')
      expect(html).toContain('Reply')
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
        cards + '[data-translation-slug] :is(.deck-name, .deck-cover-name)',
      )
      expect(
        await names.evaluateAll((nodes) =>
          nodes.map((node) => getComputedStyle(node).opacity),
        ),
      ).toEqual(Array(10).fill('0'))
      const before = await positions(page)
      gates[0].resolve()
      await button.waitFor()
      expect(await pairs(page)).toEqual(expected(translated))
      expect(await positions(page)).toEqual(before)
      await expect
        .poll(() => page.locator(cards + ' img[data-cover][hidden]').count())
        .toBe(titles.length)
      const main = page.locator(
        '[data-viewer-page-nav] [data-viewer-translation]',
      )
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
    const toggle = page.getByRole('button', { name: 'Automatic translation' })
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
