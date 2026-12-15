import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import {
  english,
  openReading,
  original,
  readingTranslationTests,
} from './test-reading-translation'

const { seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const title = original('月の観察', 1)

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('resume', title, 1)
})

test('F50-AC116 F50-AC117 F50-AC124: Given only a translated title at 390px, When the reader chooses original and resumes translation in vertical reading, Then the viewer restores the notice and can show the original again', () =>
  withReader('start', async (page, model, posts) => {
    await page.setViewportSize({ width: 390, height: 844 })
    // Both frames run the real page script on a slide without text.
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
    await page.goto(`${TEST_ORIGIN}/@owner/resume?lang=en`)
    const empty = page.locator(
      '#deck[data-empty-reply]:not([data-translation-hold])',
    )
    await empty.waitFor()
    model.open()
    const row = page.locator('[data-viewer-translation]')
    const heading = page.locator('.viewer-title h1')
    const restoreOriginal = async () => {
      await expect.poll(() => heading.textContent()).toBe(english(1))
      await row
        .getByText('Auto-translated from Japanese', { exact: true })
        .waitFor()
      await row.getByRole('button', { name: 'Show original' }).click()
      await expect.poll(() => heading.textContent()).toBe(title)
      await expect.poll(() => row.getAttribute('hidden')).not.toBeNull()
    }
    await restoreOriginal()
    await openReading(page, 1)
    const header = page.locator('.reading-title')
    await expect.poll(() => header.textContent()).toBe(title)
    await page.getByRole('button', { name: 'Automatic translation' }).click()
    await expect.poll(() => header.textContent()).toBe(english(1))
    // Check the restored notice after the main frame has answered again.
    await page
      .locator('#deck')
      .evaluate((el) => el.removeAttribute('data-empty-reply'))
    await page.locator('.reading-back').click()
    await page.locator('.reading-screen').waitFor({ state: 'hidden' })
    await empty.waitFor()
    await restoreOriginal()
    expect(
      posts.requests
        .filter((request) =>
          request.url().endsWith('/translations/owner/resume'),
        )
        .map((request) => request.postDataJSON().texts),
    ).toEqual([[title]])
  }))
