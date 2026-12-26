import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import type { Page, Request } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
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
const cards = '.gathering .slide-list > li'
/** As wide as a small cover: a browser counts the pixels of one by that. */
const picture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"/>'
/** The version whose cover, of either size, is there to load. */
let loadedVersion: string
const covered = (request: Request) =>
  new URL(request.url()).pathname.includes(loadedVersion)

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  await seedCommunity(db, {
    id: 5,
    handle: 'readers',
    links: ['https://group.connpass.com/'],
  })
  await seedPublic(db, failed.slug, 30, failed.title)
  loadedVersion = await seedPublic(db, 'sea', 20, loaded)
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
  const secondMeeting = 'https://group.connpass.com/event/43/'
  await seedTalkLink(db, { deckId: failed.slug, url: secondMeeting })
  for (const [slug, title] of [
    ['notes', '資料'],
    ['flowers', curated],
  ] as const) {
    const added = await addExternalTalk(db, {
      communityId: 5,
      meetingUrl: secondMeeting,
      url: 'https://slides.example/' + slug,
      title,
      presenter: '',
      playerUrl: null,
      addedBy: OWNER_ID,
      now: 50,
    })
    expect(added.kind).toBe('added')
  }
})

function checkOriginals(html: string) {
  const rows = DomUtils.findAll(
    (el) => el.attribs.class === 'timeline-card-body',
    parseDocument(html).children,
  )
  expect(rows).toHaveLength(4)
  for (const [i, row] of rows.entries()) {
    const title = [failed.title, loaded, registered, curated][i]
    const link = DomUtils.findOne(
      (el) => el.attribs.class === 'card-cover compact-slide slide',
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

function markedSlugs(html: string) {
  return DomUtils.findAll(
    (el) =>
      el.attribs.class === 'deck-card' && 'data-translation-hold' in el.attribs,
    parseDocument(html).children,
  )
    .map((row) => row.attribs['data-translation-slug'])
    .sort()
}

// Author images also carry data-cover.
const failedCover = '.deck-cover > .deck-cover-name ~ img[data-cover][hidden]'

const positions = (page: Page) =>
  page.locator(cards).evaluateAll(async (rows) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(resolve))
    return rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    })
  })

const labels = (page: Page, selector = cards) =>
  page
    .locator(selector)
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
        covered(route.request())
          ? route.fulfill({ contentType: 'image/svg+xml', body: picture })
          : route.abort(),
      )
      model.open()
      const gate = Promise.withResolvers<void>()
      await page.route('**/api/public/translations/titles', async (route) => {
        await gate.promise
        await route.fallback()
      })
      // Sample at failure, after the client's mutation callback and before paint.
      await page.addInitScript(() => {
        const observer = new MutationObserver(() => {
          const cover = document.querySelector(
            '.gathering li:first-child .deck-cover:has(> img[data-cover][hidden])',
          )
          if (!cover) return
          observer.disconnect()
          queueMicrotask(() => {
            const name = cover.querySelector('.deck-cover-name')!
            name.setAttribute(
              'data-initial-opacity',
              getComputedStyle(name).opacity,
            )
          })
        })
        observer.observe(document, {
          subtree: true,
          attributeFilter: ['hidden'],
        })
      })
      const response = await page.goto(url)
      await stylesApplied(page)
      checkOriginals(await response!.text())
      const rows = page.locator(cards)
      const fallback = rows.first().locator('.deck-cover-name')
      const image = rows
        .nth(1)
        .locator('.deck-cover[data-loaded] > img[data-cover]')
      await image.waitFor()
      await rows.first().locator(failedCover).waitFor({
        state: 'attached',
      })
      const batches = () =>
        posts.requests
          .filter((request) => request.url().endsWith('/titles'))
          .map((request) => request.postDataJSON())
      await expect.poll(batches).toEqual([{ target: 'en', items: [failed] }])
      const before = await positions(page)
      // The line of the notice stands in the space under the name.
      expect(
        await page.evaluate(() => {
          const [name, list] = ['h1', '.slide-list'].map((part) =>
            document.querySelector(part)!.getBoundingClientRect(),
          )
          return list!.top - name!.bottom
        }),
      ).toBeCloseTo(width === 390 ? 46 : 0.038 * width, 0)
      const button = page.getByRole('button', { name: 'Show original' })
      expect(await button.count()).toBe(0)
      const opacity = () =>
        fallback.evaluate((el) => getComputedStyle(el).opacity)
      expect(await fallback.getAttribute('data-initial-opacity')).toBe('0')
      gate.resolve()
      await button.waitFor()
      const notice = page.locator('.gathering [data-viewer-translation]')
      expect(await notice.count()).toBe(1)
      expect(await notice.innerText()).toContain('Auto-translated')
      const pairs = (first: string) =>
        [first, loaded, registered, curated].map((title) => [title, title])
      await expect.poll(() => labels(page)).toEqual(pairs(english(1)))
      expect(await fallback.isVisible()).toBe(true)
      expect(await opacity()).toBe('1')
      expect(await image.isVisible()).toBe(true)
      expect(await positions(page)).toEqual(before)
      // The disc of the first cover looks out behind these words, not over them.
      await rows.first().locator('a.slide').focus()
      expect(
        await notice.evaluate((line) => {
          const words = line.querySelector('p')!
          const { left, top, height } = words.getBoundingClientRect()
          return [
            Number(getComputedStyle(line).zIndex) >
              Number(getComputedStyle(document.activeElement!).zIndex),
            getComputedStyle(words).backgroundColor,
            words.contains(
              document.elementFromPoint(left + 4, top + height / 2),
            ),
          ]
        }),
      ).toEqual([true, 'rgb(255, 255, 255)', true])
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

test('F50-AC150: Given two meetings sharing a public deck on the Links tab, When both covers fail, Then one POST and one notice serve both meetings and Show original restores both', () =>
  withReader('start', async (page, model, posts) => {
    await page.setViewportSize({ width: 1280, height: 1600 })
    await page.route('**/covers/**', (route) =>
      covered(route.request())
        ? route.fulfill({ contentType: 'image/svg+xml', body: picture })
        : route.abort(),
    )
    model.open()
    // Let both image failures reach the list before its queued send runs.
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(new Date(60_000))
    const response = await page.goto(TEST_ORIGIN + '/@readers')
    expect(markedSlugs(await response!.text())).toEqual(['sea', 'sky', 'sky'])
    const shared = '.community-event .deck-card[data-translation-slug="sky"]'
    expect(await page.locator('.community-event').count()).toBe(2)
    await expect
      .poll(() => page.locator(shared).locator(failedCover).count())
      .toBe(2)
    await page.clock.runFor(1)
    await page.clock.resume()
    const pairs = (title: string) => [
      [title, title],
      [title, title],
    ]
    await expect.poll(() => labels(page, shared)).toEqual(pairs(english(1)))
    const notice = page.locator('.community-page [data-viewer-translation]')
    expect(await notice.count()).toBe(1)
    expect(await notice.innerText()).toContain('Auto-translated')
    await notice.getByRole('button', { name: 'Show original' }).click()
    await expect.poll(() => labels(page, shared)).toEqual(pairs(failed.title))
    expect(
      await page.locator('.community-event [data-translation-hold]').count(),
    ).toBe(0)
    expect(
      posts.requests
        .filter((request) => request.url().endsWith('/titles'))
        .map((request) => request.postDataJSON()),
    ).toEqual([{ target: 'en', items: [failed, failed] }])
  }))

test('F50-AC148: Given related slides on an external document, When both covers fail, Then only the public slide is marked and requested', () =>
  withReader('start', async (page, model, posts) => {
    await page.setViewportSize({ width: 1280, height: 1600 })
    await page.route('**/covers/**', (route) => route.abort())
    model.open()
    const response = await page.goto(TEST_ORIGIN + '/view/slides.example/notes')
    const html = await response!.text()
    expect(markedSlugs(html)).toEqual(['sky'])
    const external = DomUtils.findOne(
      (el) =>
        el.attribs.class === 'deck-card' &&
        DomUtils.findOne(
          (link) => link.attribs.href === '/view/slides.example/flowers',
          el.children,
        ) !== null,
      parseDocument(html).children,
    )!
    expect(
      Object.keys(external.attribs).filter((key) =>
        key.startsWith('data-translation-'),
      ),
    ).toEqual([])
    const related = '.viewer-talks .deck-grid .deck-card'
    await page
      .locator(related + '[data-translation-slug="sky"]')
      .locator(failedCover)
      .waitFor({ state: 'attached' })
    await page
      .locator(related + ' a[href="/view/slides.example/flowers"]')
      .locator(failedCover)
      .waitFor({ state: 'attached' })
    await expect
      .poll(() => labels(page, related))
      .toEqual([
        [english(1), english(1)],
        [curated, curated],
      ])
    expect(
      posts.requests
        .filter((request) => request.url().endsWith('/titles'))
        .map((request) => request.postDataJSON()),
    ).toEqual([{ target: 'en', items: [failed] }])
  }))
