import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { coverShotPath } from '../covers/shot'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  TEST_ORIGIN,
} from '../publication/test-support'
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
const meetingUrl = 'https://group.connpass.com/event/42/'
const url = TEST_ORIGIN + '/link/connpass.com/event/42'
const failed = { handle: 'owner', slug: 'sky', title: original('冬の星空', 1) }
const loaded = original('海辺の生き物', 2)
const registered = original('森の野鳥', 3)
const curated = original('春の草花', 4)
const cards = '.event-talks .deck-grid .deck-card'
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
let imagePath: string

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  await seedCommunity(db, {
    id: 5,
    handle: 'readers',
    links: ['https://group.connpass.com/'],
  })
  await seedPublic(db, failed.slug, 30, failed.title)
  imagePath = coverShotPath(await seedPublic(db, 'sea', 20, loaded))
  await seedDeck(db, 'birds')
  const source = 'https://slides.example/birds'
  await db
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,published_at) VALUES (?,?,?,?,?)',
    )
    .bind('birds', source, source, registered, 10)
    .run()
  for (const deckId of [failed.slug, 'sea', 'birds'])
    await seedTalkLink(db, { deckId, url: meetingUrl })
  const result = await addExternalTalk(db, {
    communityId: 5,
    meetingUrl,
    url: 'https://slides.example/flowers',
    title: curated,
    presenter: '',
    playerUrl: null,
    addedBy: OWNER_ID,
    now: 40,
  })
  expect(result.kind).toBe('added')
})

function checkOriginals(html: string) {
  const rows = DomUtils.findAll(
    (el) => el.attribs.class === 'deck-card',
    parseDocument(html).children,
  )
  expect(rows).toHaveLength(4)
  for (const [i, row] of rows.entries()) {
    const title = [failed.title, loaded, registered, curated][i]
    const link = DomUtils.findOne(
      (el) => el.attribs.class === 'card-cover compact-slide',
      row.children,
    )!
    expect(link.attribs['aria-label']).toBe(title)
    const name = DomUtils.findOne(
      (el) => el.attribs.class === 'deck-cover-name',
      link.children,
    )!
    expect(DomUtils.textContent(name)).toBe(title)
    const marks = Object.entries(row.attribs).filter(([key]) =>
      key.startsWith('data-translation-'),
    )
    expect(Object.fromEntries(marks)).toEqual(
      i < 2
        ? {
            'data-translation-handle': 'owner',
            'data-translation-slug': [failed.slug, 'sea'][i],
            'data-translation-hold': '',
          }
        : {},
    )
  }
}

const positions = (page: Page) =>
  page.locator(cards).evaluateAll(async (rows) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(resolve))
    return rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    })
  })

const labels = (page: Page) =>
  page
    .locator(cards)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('.deck-cover-name')?.textContent,
        row.querySelector('a.card-cover')?.getAttribute('aria-label'),
      ]),
    )

for (const width of [390, 1280]) {
  test(`F50-AC147 F50-AC148 F50-AC149 F50-AC150: Given mixed covers at ${width}px, When a cover fails and the reader chooses originals, Then one POST translates only its fallback and one notice restores both names without moving cards`, () =>
    withReader('start', async (page, model, posts) => {
      await page.setViewportSize({ width, height: 844 })
      await page.route('**/covers/**', (route) =>
        new URL(route.request().url()).pathname === imagePath
          ? route.fulfill({ contentType: 'image/png', body: pixel })
          : route.abort(),
      )
      model.open()
      const gate = Promise.withResolvers<void>()
      await page.route('**/api/public/translations/titles', async (route) => {
        await gate.promise
        await route.fallback()
      })
      const response = await page.goto(url)
      await stylesApplied(page)
      checkOriginals(await response!.text())
      const rows = page.locator(cards)
      const fallback = rows.first().locator('.deck-cover-name')
      const image = rows.nth(1).locator('[data-loaded] > img[data-cover]')
      await image.waitFor()
      await rows.first().locator('img[data-cover][hidden]').waitFor({
        state: 'attached',
      })
      const batches = () =>
        posts.requests
          .filter((request) => request.url().endsWith('/titles'))
          .map((request) => request.postDataJSON())
      await expect.poll(batches).toEqual([{ target: 'en', items: [failed] }])
      const before = await positions(page)
      const button = page.getByRole('button', { name: 'Show original' })
      expect(await button.count()).toBe(0)
      const opacity = () =>
        fallback.evaluate((el) => getComputedStyle(el).opacity)
      expect(await opacity()).toBe('0')
      gate.resolve()
      await button.waitFor()
      const notice = page.locator('.event-talks [data-viewer-translation]')
      expect(await notice.count()).toBe(1)
      expect(await notice.innerText()).toContain('Auto-translated')
      const pairs = (first: string) =>
        [first, loaded, registered, curated].map((title) => [title, title])
      await expect.poll(() => labels(page)).toEqual(pairs(english(1)))
      expect(await fallback.isVisible()).toBe(true)
      expect(await opacity()).toBe('1')
      expect(await image.isVisible()).toBe(true)
      expect(await positions(page)).toEqual(before)
      await button.click()
      await expect.poll(() => labels(page)).toEqual(pairs(failed.title))
      expect(await button.count()).toBe(0)
      expect(
        await page.locator(cards + '[data-translation-hold]').count(),
      ).toBe(0)
      expect(await positions(page)).toEqual(before)
      expect(batches()).toEqual([{ target: 'en', items: [failed] }])
    }))
}
