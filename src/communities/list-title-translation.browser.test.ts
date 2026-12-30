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
const cards = '.community-page .slide-list > li'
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

/** Opens the slides whose covers all fail, before any title is asked for. */
async function openWithoutCovers(page: Page) {
  await page.route('**/covers/**', (route) => route.abort())
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(new Date(60_000))
  const response = await page.goto(url)
  await stylesApplied(page)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  await expect
    .poll(() => page.locator(cards + ' img[data-cover][hidden]').count())
    .toBe(talks.length)
  await page.clock.runFor(1)
  await page.clock.resume()
  return response!.text()
}

for (const width of [390, 1280]) {
  test(`F50-AC272 F50-AC293 F50-AC292: Given two authors at ${width}px, When their titles are translated and the reader chooses originals, Then each was asked for once, and one notice controls both cards without moving either`, () =>
    withReader('start', async (page, model, posts) => {
      await page.setViewportSize({ width, height: 844 })
      model.open()
      const gate = Promise.withResolvers<void>()
      await page.route('**/api/public/translations/titles', async (route) => {
        await gate.promise
        await route.fallback()
      })
      await openWithoutCovers(page)
      // A title is due once its cover has failed, which need not be at once for both,
      // nor in the order of the list.
      const asked = () =>
        posts.requests
          .filter((request) => request.url().endsWith('/titles'))
          .flatMap((request): typeof talks => request.postDataJSON().items)
          .toSorted((a, b) => b.handle.localeCompare(a.handle))
      await expect.poll(asked).toEqual(talks)
      const before = await positions(page)
      const originals = talks.map(({ title }) => [title, title])
      expect(await pairs(page)).toEqual(originals)
      const button = page.getByRole('button', { name: 'Show original' })
      expect(await button.count()).toBe(0)
      // A later update could hide that the words of a cover changed before its name.
      const titles = page.locator(cards).locator('.deck-cover-name')
      await titles.evaluateAll((nodes) => {
        for (const node of nodes) {
          const observer = new MutationObserver(() => {
            observer.disconnect()
            const name = node.closest('a')!.getAttribute('aria-label')
            node.setAttribute(
              'data-first',
              JSON.stringify([node.textContent, name]),
            )
          })
          observer.observe(node, { characterData: true, subtree: true })
        }
      })
      gate.resolve()
      await button.waitFor()
      const translated = [1, 2].map((n) => [english(n), english(n)])
      await expect.poll(() => pairs(page)).toEqual(translated)
      expect(
        await titles.evaluateAll((nodes) =>
          nodes.map((node) =>
            JSON.parse(node.getAttribute('data-first') ?? 'null'),
          ),
        ),
      ).toEqual(translated)
      const notice = page.locator('.community-page [data-viewer-translation]')
      expect(await notice.count()).toBe(1)
      expect(await notice.innerText()).toContain('Auto-translated')
      expect(await positions(page)).toEqual(before)
      await button.click()
      await expect.poll(() => pairs(page)).toEqual(originals)
      expect(await button.count()).toBe(0)
      expect(await positions(page)).toEqual(before)
      expect(asked()).toEqual(talks)
    }))

  test(`F50-AC142 F50-AC293: Given one author opted out at ${width}px, When the slides open, Then only the other title is marked, sent and translated`, async () => {
    await setTranslationAllowed(db, bob, false, 1)
    try {
      await withReader('start', async (page, model, posts) => {
        await page.setViewportSize({ width, height: 844 })
        model.open()
        const html = await openWithoutCovers(page)
        expect(html.match(/data-translation-slug/g)).toHaveLength(1)
        await expect
          .poll(() => pairs(page))
          .toEqual([
            [english(1), english(1)],
            [talks[1].title, talks[1].title],
          ])
        const stopped = page.locator(cards).nth(1)
        expect(await stopped.getAttribute('data-translation-slug')).toBeNull()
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
