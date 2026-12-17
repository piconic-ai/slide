import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { seedPublic, TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { stylesApplied } from '../test-page-ready'
import { modelLines, readModelInput } from '../translations/test-model'
import { keepArticle } from './store'

const { db, seedSlides, withReader } = await readingTranslationTests(
  {
    ...server,
    fetch(request, env, ctx) {
      Object.assign(env, { TRANSLATED_COVER_SHOTS: 'on' })
      return server.fetch(request, env, ctx)
    },
  },
  drizzle,
  process.env.BROWSER,
)

const cases = [
  {
    ids: 'F50-AC227 F50-AC257',
    language: 'ja',
    source: 'en',
    slug: 'sky',
    prose: 'Look at the sky',
    body: 'Blue sky',
    translated: '青い空',
    article: '空を見よう',
  },
  {
    ids: 'F50-AC235',
    language: 'en',
    source: 'ja',
    slug: 'sea',
    prose: '海を見よう',
    body: '青い海',
    translated: 'Blue sea',
    article: 'Look at the sea',
  },
] as const
let other: string

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  other = await seedPublic(db, 'other', 2, 'Other')
  for (const { slug, prose } of cases) {
    await seedSlides(slug, '123', 2)
    await keepArticle(db, {
      deckId: slug,
      body: [
        prose,
        `${TEST_ORIGIN}/@owner/${slug}/2`,
        `${TEST_ORIGIN}/@owner/other/2`,
      ].join('\n\n'),
      status: 'published',
      citations: [],
      now: 5,
    })
  }
})

// Both frames use the real page script. Only the article page has text.
function slides(source: string, body: string) {
  return `<!doctype html><html lang="${source}"><meta charset="utf-8">
    <style>svg {display:none; width:100%} svg.current {display:block}</style>
    <body>
      <svg data-marpit-svg="" viewBox="0 0 640 360"><circle cx="320" cy="180" r="90"/></svg>
      <svg data-marpit-svg="" viewBox="0 0 640 360">
        <foreignObject width="640" height="360"><section><h1>${body}</h1></section></foreignObject>
      </svg>
      <script>document.querySelectorAll('svg')[location.hash === '#2' ? 1 : 0].classList.add('current')</script>
      <script src="/_preview/pages.js"></script>
    </body></html>`
}

async function checkMonitor(page: Page, requests: string[]) {
  const probe = `/covers/ja/${other}.jpg`
  await page.route(TEST_ORIGIN + probe, (route) =>
    route.fulfill({ status: 404, body: '' }),
  )
  await page.evaluate(async (path) => {
    const image = new Image()
    image.src = path
    await image.decode().catch(() => {})
  }, probe)
  expect(requests).toEqual([probe])
}

for (const item of cases) {
  const { ids, language, source, slug, body, translated, article } = item
  test(`${ids}: Given a published article in the ${language} viewer, When its own frame translates in place, Then the other deck keeps its original image without translated image requests`, async () => {
    await withReader('start', async (page, model, posts) => {
      const requests: string[] = []
      const original = `/covers/${other}/2.jpg`
      const covers: string[] = []
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname
        if (path === original) covers.push(path)
        if (/^\/covers\/(ja|en)\//.test(path)) requests.push(path)
      })
      await page.route('https://*.content.example/**', (route) => {
        if (route.request().resourceType() !== 'document')
          return route.fallback()
        return route.fulfill({
          contentType: 'text/html',
          body: slides(source, body),
        })
      })
      model.open()
      model.run.mockImplementation(async (_, { messages }) => {
        const { pages } = readModelInput(messages)
        const content = modelLines(pages, source, (text) =>
          text === body ? translated : article,
        )
        return { choices: [{ message: { content } }] }
      })
      const gate = Promise.withResolvers<void>()
      const endpoint = `${TEST_ORIGIN}/api/public/translations/owner/${slug}`
      await page.route(endpoint, async (route) => {
        const { texts } = route.request().postDataJSON()
        if (texts.includes(body)) await gate.promise
        await route.fallback()
      })
      try {
        await page.goto(`${TEST_ORIGIN}/@owner/${slug}?lang=${language}`)
        await stylesApplied(page)
        expect(await page.locator('html').getAttribute('lang')).toBe(language)
        const box = page.locator('div[data-article-frame]')
        await box.scrollIntoViewIfNeeded()
        const frame = await box.locator('iframe').elementHandle()
        const heading = box
          .frameLocator('iframe')
          .locator('svg.current h1:visible')
        await expect.poll(() => heading.allTextContents()).toEqual([body])
        const image = page.locator('.article-embed img[data-cover]')
        await image.scrollIntoViewIfNeeded()
        const loaded = () =>
          image.evaluate((el: HTMLImageElement) =>
            el.complete && el.naturalWidth > 0 ? el.currentSrc : '',
          )
        await expect.poll(loaded).toBe(TEST_ORIGIN + original)
        expect(covers).toContain(original)
        const position = () =>
          frame.evaluate((el) => {
            const rect = el.getBoundingClientRect()
            const parent = el.parentElement!.getBoundingClientRect()
            const { x, y, width, height } = rect
            return [x - parent.x, y - parent.y, width, height]
          })
        const before = await position()
        gate.resolve()
        await expect.poll(() => heading.allTextContents()).toEqual([translated])
        const prose = page.locator('.article-text [data-article-piece]')
        await expect.poll(() => prose.allTextContents()).toEqual([article])
        await posts.waitForIdle()
        expect(await frame.evaluate((el) => el.isConnected)).toBe(true)
        expect(await position()).toEqual(before)
        expect(await loaded()).toBe(TEST_ORIGIN + original)
        expect(await image.isVisible()).toBe(true)
        expect(requests).toEqual([])
        await checkMonitor(page, requests)
      } finally {
        gate.resolve()
      }
    })
  }, 30_000)
}
