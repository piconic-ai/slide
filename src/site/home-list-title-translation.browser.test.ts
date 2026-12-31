import { READING_TRANSLATION_STATE_EVENT } from '../share/viewer-translation-events'
import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import type { Browser, Locator } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { accounts } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { serve } from '../share/test-page-nav-browser'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { HOME_SLIDES_FIRST } from './home-slides'
import { setTranslationAllowed } from '../translations/author-setting-store'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  AI: {
    async run(_model: string, input: { messages: ChatMessage[] }) {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'en', (text) => '訳：' + text)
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

/** As large as a cover: by its `srcset` a pixel would come out as none. */
const picture =
  '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"/>'
/** The versions whose covers cannot be read. */
const failures = new Set<string>()
let browser: Browser
let cookie: string
let sea: string

beforeAll(async () => {
  await applyMigrations(db)
  cookie = await signIn(env)
  for (const [id, handle] of [
    ['2', 'bob'],
    ['3', 'carol'],
  ])
    await drizzle(db)
      .insert(accounts)
      .values({ user_id: id, handle, created_at: 1 })
  await setTranslationAllowed(db, '3', false, 1)
  failures.add(await seedPublic(db, 'sky', 100, 'Sky'))
  sea = await seedPublic(db, 'sea', 99, 'Sea')
  for (let i = 0; i < 10; i++)
    await seedPublic(db, 'image-' + i, 98 - i, 'Image ' + i)
  failures.add(await seedPublic(db, 'forest', 80, 'Forest', '2'))
  failures.add(await seedPublic(db, 'denied', 79, 'Denied', '3'))
  failures.add(await seedPublic(db, 'same', 78, '日本語', '2'))
  failures.add(await seedPublic(db, 'last', 10, 'Last', '2'))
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
  expect(cards).toHaveLength(HOME_SLIDES_FIRST)
  for (const [i, card] of cards.entries()) {
    const expected = i === 0 ? 'Sky' : i === 1 ? 'Sea' : 'Image ' + (i - 2)
    const cover = DomUtils.findOne(
      (el) => el.attribs.class === 'card-cover compact-slide slide',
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
  const late = Promise.withResolvers<void>()
  await page.route('**/*', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const cover = /^\/covers\/small\/\d+\/([^/]+)\.webp$/.exec(path)?.[1]
    if (cover) {
      if (delaySea && cover === sea) {
        await late.promise
        return route.abort()
      }
      return failures.has(cover)
        ? route.abort()
        : route.fulfill({ contentType: 'image/svg+xml', body: picture })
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
  const list = page.locator('.home-slides')
  const rows = list.locator('.timeline-card-body')
  const select = (kind: 'original' | 'auto-seen') =>
    page
      .locator('main > .page')
      .evaluate(
        (page, { type, kind }) =>
          page.dispatchEvent(new CustomEvent(type, { detail: { kind } })),
        { type: READING_TRANSLATION_STATE_EVENT, kind },
      )
  return { page, batches, first, late, list, rows, select }
}

/** A card of a slide, once its cover is on the screen and has failed. */
async function failedCard(list: Locator, href: string) {
  const card = list.locator('.timeline-card-body').filter({
    has: list.page().locator(`a.card-cover[href="${href}"]`),
  })
  await card.scrollIntoViewIfNeeded()
  await card
    .locator('.deck-cover > img[data-cover][hidden]')
    .waitFor({ state: 'attached' })
  return card
}

const expectedBatches = (...slugs: string[]) =>
  slugs.map((slug) => ({ target: 'ja', slugs: [slug] }))

test.each([390, 1280])(
  'F50-AC151 F50-AC303: Given original covers at %ipx, When the reader switches to originals, adds cards and switches back and forth, Then only new titles need translation and the first card stays in place',
  async (width) => {
    const { page, batches, first, list, rows, select } = await open(width)
    try {
      await rows.nth(1).locator('.deck-cover[data-loaded]').waitFor()
      await expect.poll(() => batches).toEqual(expectedBatches('sky'))
      const before = await positions(rows)
      const turn = page.locator('.words-switch')
      const mark = (isTranslated: boolean) =>
        rows.nth(4).evaluate((card: HTMLElement, isTranslated) => {
          card.toggleAttribute('data-title-translated', isTranslated)
        }, isTranslated)
      // The fifth is folded away, so nothing that is seen leads anywhere yet.
      expect(await rows.nth(4).isVisible()).toBe(false)
      await mark(true)
      expect(await turn.isVisible()).toBe(false)
      await mark(false)
      first.resolve()
      await checkTitle(rows.first(), '訳：Sky')
      expect(await turn.isVisible()).toBe(true)
      await checkTitle(rows.nth(1), 'Sea')
      expect(await positions(rows)).toEqual(before)
      await select('original')
      await checkTitle(rows.first(), 'Sky')
      expect(await positions(rows)).toEqual(before)
      expect(await turn.isVisible()).toBe(false)
      await list.getByRole('button', { name: 'もっと見る' }).click()
      const last = await failedCard(list, '/@bob/last')
      await checkTitle(last, 'Last')
      await mark(true)
      expect(await turn.isVisible()).toBe(true)
      await mark(false)
      expect(batches).toEqual(expectedBatches('sky'))
      await select('auto-seen')
      await checkTitle(rows.first(), '訳：Sky')
      await checkTitle(last, '訳：Last')
      const asked = batches.flatMap(({ slugs }) => slugs)
      expect(asked.filter((slug) => slug === 'sky')).toHaveLength(1)
      await select('original')
      await checkTitle(rows.first(), 'Sky')
      await checkTitle(last, 'Last')
    } finally {
      first.resolve()
      await page.close()
    }
  },
)

test('F50-AC151 F50-AC303: Given translated titles, When covers fail later and in cards that were added, Then only eligible titles are asked for, each once, and the first ones never change back', async () => {
  const { page, batches, first, late, list, rows, select } = await open(
    1280,
    true,
  )
  try {
    first.resolve()
    await checkTitle(rows.first(), '訳：Sky')
    const watch = await rows.first().evaluateHandle((card) => {
      let changed = false
      let frame: number
      function sample() {
        const name = card.querySelector('.deck-cover-name')
        const link = card.querySelector('a.card-cover')
        if (
          name?.textContent !== '訳：Sky' ||
          link?.getAttribute('aria-label') !== '訳：Sky'
        )
          changed = true
        frame = requestAnimationFrame(sample)
      }
      sample()
      return () => {
        cancelAnimationFrame(frame)
        return changed
      }
    })
    late.resolve()
    await checkTitle(await failedCard(list, '/@owner/sea'), '訳：Sea')
    await list.getByRole('button', { name: 'もっと見る' }).click()
    await checkTitle(await failedCard(list, '/@bob/forest'), '訳：Forest')
    const denied = await failedCard(list, '/@carol/denied')
    await checkTitle(denied, 'Denied')
    expect(await denied.getAttribute('data-translation-handle')).toBeNull()
    await checkTitle(await failedCard(list, '/@bob/same'), '日本語')
    await checkTitle(await failedCard(list, '/@bob/last'), '訳：Last')
    const asked = batches.flatMap(({ slugs }) => slugs)
    expect(asked.toSorted()).toEqual(['forest', 'last', 'sea', 'sky'])
    expect(await watch.evaluate((stop) => stop())).toBe(false)
    await watch.dispose()
    await select('original')
    await checkTitle(rows.first(), 'Sky')
    await checkTitle(rows.last(), 'Last')
  } finally {
    first.resolve()
    late.resolve()
    await page.close()
  }
})
