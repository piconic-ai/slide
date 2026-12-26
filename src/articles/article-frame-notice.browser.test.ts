import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import {
  english,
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
const japanese = original('空', 2)

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('talk', '空', 2)
  await keepArticle(db, {
    deckId: 'talk',
    body: viewer + '/2',
    status: 'published',
    citations: [],
    now: 5,
  })
})

// Both frames load the same deck and use the real page script.
const slides = `<!doctype html><html lang="ja"><meta charset="utf-8">
  <style>svg {display:none; width:100%} svg.current {display:block}</style>
  <body>
    <svg data-marpit-svg="" viewBox="0 0 640 360"><circle cx="320" cy="180" r="90"/></svg>
    <svg data-marpit-svg="" viewBox="0 0 640 360">
      <foreignObject width="640" height="360"><section><h1>${japanese}</h1></section></foreignObject>
    </svg>
    <script>document.querySelectorAll('svg')[location.hash === '#2' ? 1 : 0].classList.add('current')</script>
    <script src="/_preview/pages.js"></script>
  </body></html>`

function observeRow() {
  if (window !== top) return
  function measure() {
    const row = document.querySelector<HTMLElement>('[data-viewer-translation]')
    if (row) {
      const height = row.getBoundingClientRect().height
      row.dataset.firstHeight ??= String(height)
    } else requestAnimationFrame(measure)
  }
  requestAnimationFrame(measure)
  window.addEventListener('message', (event) => {
    const deck = document.querySelector<HTMLIFrameElement>('#deck')
    if (
      deck &&
      event.source === deck.contentWindow &&
      event.data?.type === 'slide:text' &&
      event.data.texts?.length === 0
    )
      deck.dataset.emptyReply = ''
  })
}

test('F50-AC225 F50-AC226 F50-AC213: Given a textless first slide, When only the article frame translates, Then the reserved row shows the notice without moving the title and Show original restores the frame and collapses the row', async () => {
  await withReader('start', async (page, model) => {
    // Only the embedded page should be able to show the notice.
    await page.route('**/api/public/translations/**', (route) => {
      const { texts } = route.request().postDataJSON()
      if (texts?.length === 1 && texts[0] === '空')
        return route.fulfill({ json: { translated: false } })
      return route.fallback()
    })
    await page.route('https://*.content.example/**', (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback()
      return route.fulfill({ contentType: 'text/html', body: slides })
    })
    await page.addInitScript(observeRow)
    await page.goto(viewer + '?lang=en')
    await stylesApplied(page)
    await page.locator('#deck[data-empty-reply]').waitFor({ state: 'attached' })
    const row = page.locator('[data-viewer-translation]')
    const height = () => row.evaluate((el) => el.getBoundingClientRect().height)
    const title = page.locator('.viewer-title h1')
    await page
      .locator('.viewer-title h1:not([data-translation-hold])')
      .waitFor()
    const position = () => title.evaluate((el) => el.getBoundingClientRect().y)
    const heading = page
      .frameLocator('div[data-article-frame] iframe')
      .locator('svg.current h1:visible')
    await expect.poll(() => heading.allTextContents()).toEqual([japanese])
    await expect.poll(() => row.getAttribute('data-first-height')).toBe('64')
    expect(await height()).toBe(64)
    expect(await row.locator('.viewer-notice').isVisible()).toBe(false)
    const before = await position()
    model.open()
    await expect.poll(() => heading.allTextContents()).toEqual([english(2)])
    await row
      .getByText('Auto-translated from Japanese', { exact: true })
      .waitFor()
    const button = row.getByRole('button', {
      name: 'Show original',
      exact: true,
    })
    await button.waitFor()
    expect(await title.textContent()).toBe('空')
    expect(await height()).toBe(64)
    expect(await position()).toBe(before)
    await button.click()
    await expect.poll(() => heading.allTextContents()).toEqual([japanese])
    await expect.poll(height).toBe(0)
  })
}, 30_000)
