import { expectMark, translationMark } from '../share/test-viewer-stream'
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
// The reader fixture allows 200 code points per sentence.
const first = '星'.repeat(199) + '。'
const last = '朝になった。'
const body = first.repeat(5) + last

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('paragraph', 'Sky', 1)
  await expect(
    keepArticle(db, {
      deckId: 'paragraph',
      body,
      status: 'published',
      citations: [],
      now: 5,
    }),
  ).resolves.toBe('kept')
})

test('F50-AC110 F50-AC116: Given one Japanese paragraph over 1000 characters, When reading it in English, Then sentences are separated across batches and the original is restored exactly', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.route('**/api/public/translations/**', async (route) => {
      const { texts } = route.request().postDataJSON() as { texts: string[] }
      if (!texts.every((text) => text === first || text === last))
        return route.fallback()
      const answers = texts.map((text) =>
        text === last ? 'Morning came.' : 'Stars shone.',
      )
      await route.fulfill({ json: { translated: true, texts: answers } })
    })
    await page.goto(TEST_ORIGIN + '/@owner/paragraph?lang=en')
    const paragraph = page.locator('.article-text > p')
    await paragraph.scrollIntoViewIfNeeded()
    await expect
      .poll(() => paragraph.innerText())
      .toBe('Stars shone. '.repeat(5) + 'Morning came.')
    const mark = translationMark(page)
    await expectMark(page, 'on')
    await mark.button.click()
    await expect.poll(() => paragraph.textContent()).toBe(body)
  }))
