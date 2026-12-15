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
const row = '[data-viewer-translation]'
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
  const line = page.locator(row + ' .viewer-notice')
  expect(await line.getAttribute('aria-hidden')).toBe('true')
  expect(await line.isVisible()).toBe(false)
  const height = await line.evaluate((el) => el.getBoundingClientRect().height)
  expect(height).toBeGreaterThanOrEqual(44)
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
  const part = page.locator(row)
  await part
    .getByText('Auto-translated from Japanese', { exact: true })
    .waitFor()
  const button = part.getByRole('button', {
    name: 'Show original',
    exact: true,
  })
  await button.waitFor()
  return button
}

function watchPositions() {
  const elements = ['.viewer-title h1', '.viewer-description'].map((selector) =>
    document.querySelector(selector)!,
  )
  const initial = elements.map((el) => el.getBoundingClientRect())
  let movement = 0
  let active = true
  function sample() {
    elements.forEach((el, i) => {
      const { x, y } = el.getBoundingClientRect()
      movement = Math.max(
        movement,
        Math.abs(x - initial[i].x),
        Math.abs(y - initial[i].y),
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
  'F50-AC94 F50-AC116 F50-AC123 F50-AC124: Given a textless slide at $width px, When only the title and description translate, Then the HTML stays original, the notice moves neither element and Show original restores both and the tab',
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
      await page.locator(row + '[hidden]').waitFor({ state: 'attached' })
    }),
)

test('F50-AC116 F50-AC123 F50-AC124: Given an English title and a textless slide, When only the published article translates, Then Show original restores the article and collapses the notice', () =>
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
    await page.locator(row + '[hidden]').waitFor({ state: 'attached' })
  }))
