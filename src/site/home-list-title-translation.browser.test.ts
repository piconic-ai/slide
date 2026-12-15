import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import type { Browser, Locator } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { coverShotPath } from '../covers/shot'
import { accounts } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { follow } from '../follows/store'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { serve } from '../share/test-page-nav-browser'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { setTranslationAllowed } from '../translations/author-setting-store'
import type { ChatMessage } from '../translations/prompt'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  AI: {
    async run(_model: string, input: { messages: ChatMessage[] }) {
      const user = input.messages.find((message) => message.role === 'user')!
      const { texts } = JSON.parse(user.content) as { texts: string[] }
      const content = JSON.stringify({
        source: 'en',
        texts: texts.map((text) => '訳：' + text),
      })
      return { choices: [{ message: { content } }] }
    },
  },
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 1000,
    authorMonthlyBudgetUnits: 1000,
    unitsPerMillionChars: 100,
    authorWindowSeconds: 3600,
    authorPagesPerWindow: 100,
    maxSentences: 50,
    maxSentenceChars: 200,
    maxTotalChars: 2000,
  },
} as unknown as Env

const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const failures = new Set<string>()
let browser: Browser
let cookie: string
let delayed: string

beforeAll(async () => {
  await applyMigrations(db)
  cookie = await signIn(env)
  for (const [id, handle] of [
    ['2', 'bob'],
    ['3', 'carol'],
  ]) {
    await drizzle(db)
      .insert(accounts)
      .values({ user_id: id, handle, created_at: 1 })
    await follow(db, { follower: OWNER_ID, followee: id, now: 1 })
  }
  await setTranslationAllowed(db, '3', false, 1)
  failures.add(coverShotPath(await seedPublic(db, 'sky', 100, 'Sky')))
  delayed = coverShotPath(await seedPublic(db, 'sea', 99, 'Sea'))
  for (let i = 0; i < 10; i++)
    await seedPublic(db, 'image-' + i, 98 - i, 'Image ' + i)
  failures.add(coverShotPath(await seedPublic(db, 'forest', 80, 'Forest', '2')))
  failures.add(coverShotPath(await seedPublic(db, 'denied', 79, 'Denied', '3')))
  failures.add(coverShotPath(await seedPublic(db, 'same', 78, '日本語', '2')))
  for (let i = 0; i < 9; i++)
    await seedPublic(db, 'other-' + i, 60 - i, 'Other ' + i, '2')
  failures.add(coverShotPath(await seedPublic(db, 'last', 10, 'Last', '2')))
  browser = await openTestBrowser()
})

afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const positions = (rows: Locator) =>
  rows.evaluateAll(async (cards) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(resolve))
    return cards.map((card) => {
      const rect = card.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    })
  })

async function checkTitle(card: Locator, text: string) {
  await expect
    .poll(() => card.locator('.deck-cover-name').textContent())
    .toBe(text)
  expect(await card.locator('a.card-cover').getAttribute('aria-label')).toBe(
    text,
  )
}

function checkInitial(html: string) {
  const cards = DomUtils.findAll(
    (el) => el.attribs.class === 'timeline-card-body',
    parseDocument(html).children,
  )
  expect(cards).toHaveLength(12)
  for (const [i, card] of cards.entries()) {
    const expected = i === 0 ? 'Sky' : i === 1 ? 'Sea' : 'Image ' + (i - 2)
    const cover = DomUtils.findOne(
      (el) => el.attribs.class === 'card-cover compact-slide',
      card.children,
    )!
    expect(cover.attribs['aria-label']).toBe(expected)
    expect(DomUtils.textContent(cover).trim()).toBe(expected)
  }
}

async function open(width: number, delaySea = false) {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    locale: 'ja-JP',
  })
  const batches: { target: string; slugs: string[] }[] = []
  const first = Promise.withResolvers<void>()
  const sea = Promise.withResolvers<void>()
  await page.route('**/*', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.startsWith('/covers/')) {
      if (delaySea && path === delayed) {
        await sea.promise
        return route.abort()
      }
      return failures.has(path)
        ? route.abort()
        : route.fulfill({ contentType: 'image/png', body: pixel })
    }
    if (path === '/api/public/translations/titles') {
      const { target, items } = request.postDataJSON()
      batches.push({
        target,
        slugs: items.map((item: { slug: string }) => item.slug),
      })
      await first.promise
    }
    return serve(route, env, cookie)
  })
  const response = await page.goto(TEST_ORIGIN + '/', {
    waitUntil: 'domcontentloaded',
  })
  await stylesApplied(page)
  checkInitial(await response!.text())
  const all = page.locator('#home-tab-all-panel')
  const following = page.locator('#home-tab-following-panel')
  const notice = page.locator('.home-tabs [data-viewer-translation]')
  const original = notice.getByRole('button', { name: '原文を表示' })
  return { page, batches, first, sea, all, following, notice, original }
}

const cards = '.timeline-card-body'
const failed = '.deck-cover > img[data-cover][hidden]'

async function showMore(panel: Locator) {
  await panel.locator('.home-more').click()
  const last = panel.locator(cards).last()
  await panel.locator('a[href="/@bob/last"]').scrollIntoViewIfNeeded()
  await last.locator(failed).waitFor({ state: 'attached' })
  return last
}

async function checkMore(panel: Locator, firstTitle: string) {
  const watch = await panel.evaluateHandle((root, title) => {
    let changed = false
    let frame: number
    function sample() {
      const card = root.querySelector('.timeline-card-body')
      const name = card?.querySelector('.deck-cover-name')
      const link = card?.querySelector('a.card-cover')
      if (
        name?.textContent !== title ||
        link?.getAttribute('aria-label') !== title ||
        card?.hasAttribute('data-translation-hold')
      )
        changed = true
      frame = requestAnimationFrame(sample)
    }
    sample()
    return () => {
      cancelAnimationFrame(frame)
      return changed
    }
  }, firstTitle)
  await checkTitle(await showMore(panel), '訳：Last')
  await checkTitle(panel.locator(cards).first(), firstTitle)
  expect(await watch.evaluate((stop) => stop())).toBe(false)
  await watch.dispose()
}

const expectedBatches = (...slugs: string[]) =>
  slugs.map((slug) => ({ target: 'ja', slugs: [slug] }))

for (const width of [390, 1280]) {
  test(`F50-AC151 F50-AC153: Given twelve original covers at ${width}px, When one fails and the reader chooses originals, Then one batch and one notice preserve positions and both tabs keep added cards original`, async () => {
    const { page, batches, first, all, following, notice, original } =
      await open(width)
    try {
      const rows = all.locator(cards)
      await rows.nth(1).locator('.deck-cover[data-loaded]').waitFor()
      await all.locator('.home-more').waitFor()
      await expect
        .poll(() => all.locator('.timeline-carousel-held').count())
        .toBe(0)
      await expect.poll(() => batches).toEqual(expectedBatches('sky'))
      expect(await notice.count()).toBe(1)
      const before = await positions(rows)
      first.resolve()
      await original.waitFor()
      await checkTitle(rows.first(), '訳：Sky')
      await checkTitle(rows.nth(1), 'Sea')
      expect(await positions(rows)).toEqual(before)
      await original.click()
      await checkTitle(rows.first(), 'Sky')
      expect(await positions(rows)).toEqual(before)
      await page.locator('#home-tab-following').click()
      await following
        .locator(cards)
        .first()
        .locator(failed)
        .waitFor({ state: 'attached' })
      await checkTitle(following.locator(cards).first(), 'Forest')
      await checkTitle(await showMore(following), 'Last')
      await page.locator('#home-tab-all').click()
      await checkTitle(await showMore(all), 'Last')
      await positions(all.locator(cards))
      expect(await notice.locator('button:visible').count()).toBe(0)
      expect(
        await page.locator('.home-tabs [data-translation-hold]').count(),
      ).toBe(0)
      expect(batches).toEqual(expectedBatches('sky'))
    } finally {
      first.resolve()
      await page.close()
    }
  })

  test(`F50-AC151 F50-AC153: Given a hidden image failure at ${width}px, When following and additional cards appear, Then only the open tab requests eligible titles and reuses earlier translations`, async () => {
    const { page, batches, first, sea, all, following, original } = await open(
      width,
      true,
    )
    try {
      first.resolve()
      await original.waitFor()
      await page.locator('#home-tab-following').click()
      sea.resolve()
      await all
        .locator(cards)
        .nth(1)
        .locator(failed)
        .waitFor({ state: 'attached' })
      const rows = following.locator(cards)
      await checkTitle(rows.first(), '訳：Forest')
      for (const i of [1, 2]) {
        await rows.nth(i).scrollIntoViewIfNeeded()
        await rows.nth(i).locator(failed).waitFor({ state: 'attached' })
      }
      await checkTitle(rows.nth(1), 'Denied')
      await checkTitle(rows.nth(2), '日本語')
      expect(
        await rows.nth(1).getAttribute('data-translation-handle'),
      ).toBeNull()
      await checkMore(following, '訳：Forest')
      expect(batches).toEqual(expectedBatches('sky', 'forest', 'last'))
      await page.locator('#home-tab-all').click()
      await checkTitle(all.locator(cards).first(), '訳：Sky')
      await checkTitle(all.locator(cards).nth(1), '訳：Sea')
      await checkMore(all, '訳：Sky')
      expect(batches).toEqual(expectedBatches('sky', 'forest', 'last', 'sea'))
      await original.click()
      await checkTitle(all.locator(cards).first(), 'Sky')
      await checkTitle(all.locator(cards).last(), 'Last')
    } finally {
      first.resolve()
      sea.resolve()
      await page.close()
    }
  })
}
