import { expectMark, translationMark } from './test-viewer-stream'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { keepArticle } from '../articles/store'
import { deployments } from '../db/schema'
import { TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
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
const suffix = ' - @owner - slide.community'
const prose = original('月の観察', 5)
// The fake model translates chapter numbers. Distinct inputs keep the second
// viewport from receiving the first one's stored answers before the gate opens.
const decks = [
  { slug: 'phone', width: 390, chapter: 1 },
  { slug: 'wide', width: 1280, chapter: 3 },
]

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  for (const { slug, chapter } of decks) {
    await seedSlides(slug, original('星空', chapter), 1)
    await drizzle(db)
      .update(deployments)
      .set({ description: original('冬の夜空', chapter + 1) })
      .where(eq(deployments.deck_id, slug))
  }
  await seedSlides('article', 'Moon', 1)
  await expect(
    keepArticle(db, {
      deckId: 'article',
      body: prose,
      status: 'published',
      citations: [],
      now: 5,
    }),
  ).resolves.toBe('kept')
})

async function openTextlessSlide(page: Page, slug: string, width: number) {
  await page.setViewportSize({ width, height: 844 })
  // Replace only the fixture document. The real page script answers the
  // viewer's text request and releases the main frame without a translation.
  await page.route('https://*.content.example/**', (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback()
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="ja"><body>
        <svg data-marpit-svg="" viewBox="0 0 640 360"><circle cx="320" cy="180" r="90"/></svg>
        <script src="/_preview/pages.js"></script></body></html>`,
    })
  })
  await page.addInitScript(() => {
    if (window !== top) return
    window.addEventListener('message', (event) => {
      const frame = document.querySelector<HTMLIFrameElement>('#deck')
      if (
        frame &&
        event.source === frame.contentWindow &&
        event.data?.type === 'slide:text' &&
        event.data.texts?.length === 0
      )
        frame.dataset.emptyReply = ''
    })
  })
  const response = await page.goto(`${TEST_ORIGIN}/@owner/${slug}?lang=en`)
  if (!response) throw new Error('Missing viewer response')
  await stylesApplied(page)
  await page
    .locator('#deck[data-empty-reply]:not([data-translation-hold])')
    .waitFor({ state: 'attached' })
  const { root, button, status } = translationMark(page)
  expect(await root.getAttribute('data-idle')).toBe('')
  expect(await button.getAttribute('hidden')).toBeNull()
  expect(await button.isVisible()).toBe(false)
  expect(await button.isDisabled()).toBe(true)
  expect(await status.textContent()).toBe('')
  expect(await root.evaluate((el) => el.getBoundingClientRect().width)).toBe(44)
  return response.text()
}

async function checkText(page: Page, title: string, description: string) {
  await expect
    .poll(() =>
      page.evaluate(() => [
        document.querySelector('.viewer-title h1')?.textContent,
        document.title,
        document.querySelector('.viewer-description')?.textContent,
      ]),
    )
    .toEqual([title, title + suffix, description])
}

async function originalButton(page: Page) {
  const mark = translationMark(page)
  await expectMark(page, 'on')
  const size = page.viewportSize()!
  const next =
    size.width > 760
      ? page.getByRole('button', { name: /full\s?screen/i })
      : page.locator('.viewer-vertical-trigger')
  const box = await mark.button.boundingBox()
  const adjacent = await next.boundingBox()
  if (!box || !adjacent) throw new Error('Missing page controls')
  expect(box).toMatchObject({ width: 44, height: 44 })
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(size.width)
  expect(box.y + box.height).toBeLessThanOrEqual(size.height)
  expect(adjacent.x - box.x).toBeGreaterThanOrEqual(44)
  expect(adjacent.x - box.x).toBeLessThan(88)
  expect(box.y + 22).toBeCloseTo(adjacent.y + adjacent.height / 2, 0)
  return mark.button
}

function watchPositions() {
  const elements = [
    '.viewer-title h1',
    '.viewer-description',
    '[data-translation-mark]',
    '.viewer-page-controls',
    '.viewer-title',
    '.stage',
  ].map((selector) => document.querySelector(selector)!)
  const initial = elements.map((el) => el.getBoundingClientRect())
  let movement = 0
  let active = true
  function sample() {
    elements.forEach((el, i) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      movement = Math.max(
        movement,
        Math.abs(x - initial[i].x),
        Math.abs(y - initial[i].y),
        ...(i < 2
          ? []
          : [
              Math.abs(width - initial[i].width),
              Math.abs(height - initial[i].height),
            ]),
      )
    })
    if (active) requestAnimationFrame(sample)
  }
  sample()
  return () => {
    active = false
    sample()
    return movement
  }
}

test.each(decks)(
  'F50-AC94 F50-AC116 F50-AC279 F50-AC278: Given a textless slide at $width px, When only the title and description translate, Then the HTML stays original, the mark moves neither element and switching it off restores both and the tab',
  ({ slug, width, chapter }) =>
    withReader('start', async (page, model) => {
      const title = original('星空', chapter)
      const description = original('冬の夜空', chapter + 1)
      const html = await openTextlessSlide(page, slug, width)
      const source = await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html')
        return [
          doc.querySelector('.viewer-title h1')?.textContent,
          doc.title,
          doc.querySelector('.viewer-description')?.textContent,
        ]
      }, html)
      expect(source).toEqual([title, title + suffix, description])
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      const stop = await page.evaluateHandle(watchPositions)
      model.open()
      await checkText(page, english(chapter), english(chapter + 1))
      const button = await originalButton(page)
      expect(await stop.evaluate((finish) => finish())).toBe(0)
      await button.click()
      await checkText(page, title, description)
      await expectMark(page, 'off')
    }),
)

test('F50-AC116 F50-AC279 F50-AC278: Given an English title and a textless slide, When only the published article translates, Then switching the mark off restores the article and leaves the mark visible', () =>
  withReader('start', async (page, model, posts) => {
    const html = await openTextlessSlide(page, 'article', 1280)
    const source = await page.evaluate((html) => {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      return doc.querySelector('.article-text p')?.textContent
    }, html)
    expect(source).toBe(prose)
    const article = page.locator('.article-text p')
    await article.scrollIntoViewIfNeeded()
    model.open()
    await expect.poll(() => article.textContent()).toBe(english(5))
    await translationMark(page).button.scrollIntoViewIfNeeded()
    const button = await originalButton(page)
    expect(await page.title()).toBe('Moon' + suffix)
    expect(
      posts.requests
        .filter((request) =>
          request.url().endsWith('/translations/owner/article'),
        )
        .map((request) => request.postDataJSON().texts),
    ).toEqual([[prose]])
    await button.click()
    await expect.poll(() => article.textContent()).toBe(prose)
    await expectMark(page, 'off')
  }))
