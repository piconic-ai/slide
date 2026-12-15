import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { keepArticle } from './store'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const body = '月を見る'

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('jump', 'Sky', 1)
  await keepArticle(db, {
    deckId: 'jump',
    body,
    status: 'published',
    citations: [],
    now: 5,
  })
})

test('F50-AC109 F50-AC111: Given a distant article, When jumping at least three screens, Then no frame shows the original before translation', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.addInitScript(() => {
      if (window !== top) return
      const observer = new MutationObserver(() => {
        const section = document.querySelector<HTMLElement>('.viewer-article')
        if (!section) return
        section.style.marginTop = '400vh'
        observer.disconnect()
      })
      observer.observe(document, { childList: true, subtree: true })
    })
    const gate = Promise.withResolvers<void>()
    const requests: string[][] = []
    await page.route('**/api/public/translations/**', async (route) => {
      const { texts } = route.request().postDataJSON() as { texts: string[] }
      if (!texts.includes(body)) return route.fallback()
      requests.push(texts)
      await gate.promise
      await route.fulfill({ json: { translated: true, texts: ['Moon'] } })
    })
    await page.goto(TEST_ORIGIN + '/@owner/jump?lang=en')
    await page.locator('.article-text:not([data-translation-hold])').waitFor()
    expect(requests).toEqual([])
    const frames = await page.evaluateHandle(() => {
      const piece = document.querySelector('[data-article-piece]')!
      const start = scrollY
      const samples: string[] = []
      function tick() {
        const { top, bottom } = piece.getBoundingClientRect()
        if (top < innerHeight && bottom > 0) {
          const visible = piece.checkVisibility({
            checkOpacity: true,
            checkVisibilityCSS: true,
          })
          samples.push(visible ? piece.textContent! : '')
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      scrollBy(0, piece.getBoundingClientRect().top - innerHeight / 2)
      return { samples, distance: () => (scrollY - start) / innerHeight }
    })
    try {
      await expect.poll(() => requests).toEqual([[body]])
      await expect.poll(() => frames.evaluate((f) => f.samples.at(-1))).toBe('')
      expect(await frames.evaluate((f) => f.distance())).toBeGreaterThanOrEqual(
        3,
      )
    } finally {
      gate.resolve()
    }
    await expect
      .poll(() => frames.evaluate((f) => f.samples.at(-1)))
      .toBe('Moon')
    const samples = await frames.evaluate((f) => f.samples)
    expect(samples.filter((text) => text === body)).toHaveLength(0)
  }))
