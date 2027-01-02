import { expectMark, translationMark } from '../share/test-viewer-stream'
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

function observeMark() {
  if (window !== top) return
  function measure() {
    const mark = document.querySelector<HTMLElement>('[data-translation-mark]')
    // The page comes in parts, and a frame may be drawn with the mark still empty.
    if (mark && document.querySelector('.viewer-title')) {
      const height = mark.getBoundingClientRect().height
      mark.dataset.firstHeight ??= String(height)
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

test('F50-AC279 F50-AC226 F50-AC213: Given a textless first slide, When only the article frame translates, Then the mark appears in place and stays visible after restoring the original', async () => {
  await withReader('start', async (page, model) => {
    // Only the embedded page should be able to activate the mark.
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
    await page.addInitScript(observeMark)
    await page.goto(viewer + '?lang=en')
    await stylesApplied(page)
    await page.locator('#deck[data-empty-reply]').waitFor({ state: 'attached' })
    const mark = translationMark(page)
    const title = page.locator('.viewer-title h1')
    const position = () =>
      page.evaluate(() =>
        [
          '[data-translation-mark]',
          '.viewer-page-controls',
          '.viewer-title',
          '.stage',
          '.viewer-title h1',
        ].map((selector) => {
          const { x, y, width, height } = document
            .querySelector(selector)!
            .getBoundingClientRect()
          return [x, y + scrollY, width, height]
        }),
      )
    const heading = page
      .frameLocator('div[data-article-frame] iframe')
      .locator('svg.current h1:visible')
    await expect.poll(() => heading.allTextContents()).toEqual([japanese])
    await expect
      .poll(() => mark.root.getAttribute('data-first-height'))
      .toBe('44')
    expect(await mark.root.getAttribute('data-idle')).toBe('')
    expect(await mark.button.getAttribute('hidden')).toBeNull()
    expect(await mark.button.isVisible()).toBe(false)
    expect(await mark.button.isDisabled()).toBe(true)
    expect(await mark.status.textContent()).toBe('')
    const before = await position()
    model.open()
    await expect.poll(() => heading.allTextContents()).toEqual([english(2)])
    await expectMark(page, 'on')
    expect(await title.textContent()).toBe('空')
    const box = await mark.button.boundingBox()
    expect(box).toMatchObject({ width: 44, height: 44 })
    const control =
      page.viewportSize()!.width > 760
        ? page.getByRole('button', { name: /full\s?screen/i })
        : page.locator('.viewer-vertical-trigger')
    const next = await control.boundingBox()
    if (!box || !next) throw new Error('Missing page controls')
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + 44).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(box.y + 44).toBeLessThanOrEqual(page.viewportSize()!.height)
    expect(next.x - box.x).toBeGreaterThanOrEqual(44)
    expect(next.x - box.x).toBeLessThan(88)
    expect(next.y + next.height / 2).toBeCloseTo(box.y + 22, 0)
    expect(await position()).toEqual(before)
    await mark.button.click()
    await expect.poll(() => heading.allTextContents()).toEqual([japanese])
    await expectMark(page, 'off')
    expect(await position()).toEqual(before)
  })
}, 30_000)
