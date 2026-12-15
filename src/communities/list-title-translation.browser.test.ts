import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { accounts } from '../db/schema'
import { OWNER_ID, seedPublic, TEST_ORIGIN } from '../publication/test-support'
import {
  english,
  original,
  readingTranslationTests,
} from '../share/test-reading-translation'
import { stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { seedCommunity, seedTalkLink } from './test-communities'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const bob = '2'
const talks = [
  { handle: 'owner', slug: 'sky', title: original('冬の星空の観察方法', 1) },
  { handle: 'bob', slug: 'sea', title: original('海辺の生き物の観察方法', 2) },
]
const forest = {
  handle: 'bob',
  slug: 'forest',
  title: original('森の野鳥の観察方法', 3),
}
const cards = '.community-page .deck-grid .deck-card'
const url = TEST_ORIGIN + '/@kanagawapm/slides?lang=en'

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  await drizzle(db)
    .insert(accounts)
    .values({ user_id: bob, handle: 'bob', created_at: 1 })
  await seedCommunity(db, {
    id: 5,
    handle: 'kanagawapm',
    links: ['https://kanagawapm.connpass.com/'],
  })
  await seedCommunity(db, {
    id: 6,
    handle: 'hono',
    links: ['https://hono.connpass.com/'],
    now: 500,
  })
  await seedPublic(db, forest.slug, 10, forest.title, bob)
  await seedTalkLink(db, {
    deckId: forest.slug,
    owner: bob,
    // Connpass identifies events by number across all group subdomains.
    url: 'https://hono.connpass.com/event/2/',
  })
  for (const [i, talk] of talks.entries()) {
    const owner = i === 0 ? OWNER_ID : bob
    await seedPublic(db, talk.slug, 20 - i, talk.title, owner)
    await seedTalkLink(db, {
      deckId: talk.slug,
      owner,
      url: 'https://kanagawapm.connpass.com/event/1/',
    })
  }
})

const positions = (page: Page) =>
  page.locator(cards).evaluateAll((rows) =>
    rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    }),
  )

const pairs = (page: Page, selector = cards) =>
  page
    .locator(selector)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('.deck-name')?.textContent,
        row.querySelector('.deck-cover-name')?.textContent,
      ]),
    )

test('F50-AC143 F50-AC146: Given two communities on a profile, When the reader opens the tab and chooses originals, Then one POST translates both groups and one notice restores every title', () =>
  withReader('start', async (page, model, posts) => {
    await page.setViewportSize({ width: 1280, height: 1200 })
    await page.route('**/covers/**', (route) => route.abort())
    model.open()
    await page.goto(TEST_ORIGIN + '/@owner/communities?lang=en')
    const selector = '.followed-community-list .deck-card'
    expect(await page.locator('.followed-community').count()).toBe(2)
    await expect
      .poll(() => pairs(page, selector))
      .toEqual([1, 2, 3].map((n) => [english(n), english(n)]))
    const notice = page.locator(
      '.followed-communities [data-viewer-translation]',
    )
    expect(await notice.count()).toBe(1)
    expect(await notice.innerText()).toContain('Auto-translated')
    await notice.getByRole('button', { name: 'Show original' }).click()
    const items = [...talks, forest]
    await expect
      .poll(() => pairs(page, selector))
      .toEqual(items.map(({ title }) => [title, title]))
    expect(
      posts.requests
        .filter((request) => request.url().endsWith('/titles'))
        .map((request) => request.postDataJSON()),
    ).toEqual([{ target: 'en', items }])
  }))

for (const width of [390, 1280]) {
  test(`F50-AC143 F50-AC146 F50-AC138: Given two authors at ${width}px, When their titles translate in one POST and the reader chooses originals, Then one notice controls both cards without moving either`, () =>
    withReader('start', async (page, model, posts) => {
      await page.setViewportSize({ width, height: 844 })
      await page.route('**/covers/**', (route) => route.abort())
      model.open()
      const gate = Promise.withResolvers<void>()
      await page.route('**/api/public/translations/titles', async (route) => {
        await gate.promise
        await route.fallback()
      })
      await page.goto(url)
      await stylesApplied(page)
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      const batches = () =>
        posts.requests
          .filter((request) => request.url().endsWith('/titles'))
          .map((request) => request.postDataJSON())
      await expect.poll(batches).toEqual([{ target: 'en', items: talks }])
      const before = await positions(page)
      const originals = talks.map(({ title }) => [title, title])
      expect(await pairs(page)).toEqual(originals)
      const button = page.getByRole('button', { name: 'Show original' })
      expect(await button.count()).toBe(0)
      // A later update could hide a split at the first text change.
      const titles = page.locator(cards).locator('.deck-name, .deck-cover-name')
      await titles.evaluateAll((nodes) => {
        const observer = new MutationObserver(() => {
          observer.disconnect()
          for (const node of nodes)
            node.setAttribute('data-first-title', node.textContent ?? '')
        })
        for (const node of nodes)
          observer.observe(node, { characterData: true, subtree: true })
      })
      gate.resolve()
      await button.waitFor()
      expect(
        await titles.evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute('data-first-title')),
        ),
      ).toEqual([english(1), english(1), english(2), english(2)])
      expect(await pairs(page)).toEqual([
        [english(1), english(1)],
        [english(2), english(2)],
      ])
      const notice = page.locator('.community-page [data-viewer-translation]')
      expect(await notice.count()).toBe(1)
      expect(await notice.innerText()).toContain('Auto-translated')
      expect(await positions(page)).toEqual(before)
      await button.click()
      await expect.poll(() => pairs(page)).toEqual(originals)
      expect(await button.count()).toBe(0)
      expect(await positions(page)).toEqual(before)
      expect(batches()).toHaveLength(1)
    }))

  test(`F50-AC142 F50-AC146: Given one author opted out at ${width}px, When the slides open, Then only the other title is held, sent and translated`, async () => {
    await setTranslationAllowed(db, bob, false, 1)
    try {
      await withReader('start', async (page, model, posts) => {
        await page.setViewportSize({ width, height: 844 })
        model.open()
        const response = await page.goto(url)
        const html = await response!.text()
        expect(html.match(/data-translation-hold/g)).toHaveLength(1)
        await expect
          .poll(() => pairs(page))
          .toEqual([
            [english(1), english(1)],
            [talks[1].title, talks[1].title],
          ])
        const stopped = page.locator(cards).nth(1)
        expect(await stopped.getAttribute('data-translation-hold')).toBeNull()
        const requests = posts.requests.filter((r) =>
          r.url().endsWith('/titles'),
        )
        expect(requests.map((r) => r.postDataJSON())).toEqual([
          { target: 'en', items: [talks[0]] },
        ])
      })
    } finally {
      await setTranslationAllowed(db, bob, true, 2)
    }
  })
}
