import { expectMark, translationMark } from '../share/test-viewer-stream'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { seedPublic, TEST_ORIGIN } from '../publication/test-support'
import {
  english,
  openReading,
  original,
  readingTranslationTests,
} from '../share/test-reading-translation'
import { stylesApplied } from '../test-page-ready'
import { keepArticle } from './store'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const viewer = TEST_ORIGIN + '/@owner/talk'
const endpoint = TEST_ORIGIN + '/api/public/translations/owner/talk'
const title = 'Sky'
const prose = '第4章を読む'
const japanese = original(title, 3)
let imagePath: string

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('talk', title, 3)
  const other = await seedPublic(db, 'other', 2, '別の資料')
  imagePath = `/covers/${other}/2.jpg`
  await keepArticle(db, {
    deckId: 'talk',
    body: [prose, viewer + '/3', TEST_ORIGIN + '/@owner/other/2'].join('\n\n'),
    status: 'published',
    citations: [],
    now: 5,
  })
})

async function observeEmbeds(page: Page) {
  const box = page.locator('div[data-article-frame]')
  await box.scrollIntoViewIfNeeded()
  const frame = await box.locator('iframe').elementHandle()
  const heading = box.frameLocator('iframe').locator('svg.current h1:visible')
  const image = page.locator('.article-embed img[data-cover]')
  await image.scrollIntoViewIfNeeded()
  await expect
    .poll(() =>
      image.evaluate((el) =>
        el instanceof HTMLImageElement ? el.naturalWidth : 0,
      ),
    )
    .toBeGreaterThan(0)
  const size = () =>
    box.evaluate((el) => {
      const { width, height } = el.getBoundingClientRect()
      return { width, height }
    })
  const initial = await size()
  const captions = page.locator('.article-embed-caption')
  const before = await captions.allTextContents()
  expect(before[0]).toBe('Page 3 · press to move the slides to it')
  expect(before[1]).toContain('別の資料')
  // The original has no line above the words, so they stand higher beside the
  // disc of the reader, and the box is cut to the room there.
  return async (text: string, lineFolded = false) => {
    await expect.poll(() => heading.allTextContents()).toEqual([text])
    expect(
      await box.evaluate(
        (el, child) => el.querySelector('iframe') === child,
        frame,
      ),
    ).toBe(true)
    const { width, height } = await size()
    expect(width / height).toBeCloseTo(16 / 9, 2)
    if (!lineFolded) expect(width).toBe(initial.width)
    const link = box.getByRole('link', { name: 'Move the slides to page 3' })
    expect(await link.getAttribute('href')).toBe('/@owner/talk/3')
    expect(await link.getAttribute('data-article-jump')).toBe('3')
    expect(await captions.allTextContents()).toEqual(before)
    expect(
      await page.locator('.article-embed [data-article-piece]').count(),
    ).toBe(0)
    expect(await image.getAttribute('src')).toBe(imagePath)
    expect(await image.isVisible()).toBe(true)
    const other = page.locator('.article-embed a:has(img)')
    expect(await other.getAttribute('href')).toBe('/@owner/other/2')
  }
}

async function readBeforeTranslation(page: Page) {
  // Hold page three even if the main viewer asks for it ahead of the article.
  const gate = Promise.withResolvers<void>()
  await page.route(endpoint, async (route) => {
    const { texts } = route.request().postDataJSON()
    if (texts.includes(japanese)) await gate.promise
    await route.fallback()
  })
  try {
    await page.goto(viewer + '?lang=en')
    await stylesApplied(page)
    const check = await observeEmbeds(page)
    const article = page.locator('.article-text [data-article-piece]')
    await expect.poll(() => article.allTextContents()).toEqual([english(4)])
    await check(japanese)
    return check
  } finally {
    gate.resolve()
  }
}

test('F50-AC206 F50-AC209 F50-AC213 F50-AC215 F50-AC217 F50-AC235: Given a published article with two decks, When English arrives and the reader switches to original and back, Then page three changes in place while captions, links and the other deck image stay original', async () => {
  await withReader('start', async (page, model, posts) => {
    model.open()
    const covers: string[] = []
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname
      if (/^\/covers\/(ja|en)\//.test(path)) covers.push(path)
    })
    const check = await readBeforeTranslation(page)
    await check(english(3))
    const mark = translationMark(page)
    await expectMark(page, 'on')
    await mark.button.click()
    await check(japanese, true)
    await openReading(page, 3)
    await page
      .locator('.reading-screen')
      .getByRole('button', { name: 'Automatic translation' })
      .click()
    await page.locator('.reading-back').click()
    await page.locator('.reading-screen').waitFor({ state: 'hidden' })
    await check(english(3))
    const texts: string[][] = posts.requests
      .filter((request) => request.url() === endpoint)
      .map((request) => request.postDataJSON().texts)
    expect(texts.filter((batch) => batch.includes(prose))).toEqual([[prose]])
    expect(texts.flat().some((text) => text.includes('別の資料'))).toBe(false)
    expect(covers).toEqual([])
  })
}, 30_000)
