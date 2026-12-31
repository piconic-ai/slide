import { drizzle } from 'drizzle-orm/d1'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { seedPublic, TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { translationMark } from '../share/test-viewer-stream'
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
    ids: 'F50-AC227 F50-AC319',
    language: 'ja',
    source: 'en',
    slug: 'sky',
    prose: 'Look at the sky',
    body: 'Blue sky',
    translated: '青い空',
    article: '空を見よう',
  },
  {
    ids: 'F50-AC319',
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

for (const item of cases) {
  const { ids, language, source, slug, body, translated, article } = item
  test(`${ids}: Given a published article in the ${language} viewer, When its own frame and the page of other slides are translated, Then both change in place, and go back with the mark of the translation`, async () => {
    await withReader('start', async (page, model, posts) => {
      const original = `/covers/${other}/2.jpg`
      const pictured = `/covers/${language}/${other}/2.jpg`
      const covers: string[] = []
      const requests: string[] = []
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname
        if (path === original) covers.push(path)
        if (/^\/covers\/(ja|en)\//.test(path)) requests.push(path)
      })
      const taken = Promise.withResolvers<void>()
      await page.route(TEST_ORIGIN + pictured, async (route) => {
        await taken.promise
        await route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>',
        })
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
        const said = { [body]: translated, Other: 'べつの話' }
        const content = modelLines(
          pages,
          source,
          (text) => said[text as keyof typeof said] ?? article,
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
        // The page of the other slides stays as it is until its picture is there.
        expect(await loaded()).toBe(TEST_ORIGIN + original)
        expect(await image.isVisible()).toBe(true)
        const layer = page.locator(`img[data-cover] + img[src="${pictured}"]`)
        expect(await layer.count()).toBe(0)
        const link = page.locator(
          '.article-embed-link:not([data-article-jump])',
        )
        const caption = page.locator('.article-embed-caption').last()
        const named = async () => [
          await caption.textContent(),
          await link.getAttribute('aria-label'),
        ]
        // Their title is in English: only a reader in Japanese gets another for it.
        const names = (title: string) =>
          language === 'ja'
            ? [
                `@ownerさんの『${title}』2 ページ`,
                `@ownerさんの『${title}』2 ページを開く`,
              ]
            : [
                `“${title}” by @owner, page 2`,
                `Open page 2 of “${title}” by @owner`,
              ]
        const theirs = names(language === 'ja' ? 'べつの話' : 'Other')
        await expect.poll(named).toEqual(theirs)
        taken.resolve()
        await layer.waitFor()
        expect(new Set(requests)).toEqual(new Set([pictured]))
        expect(await layer.boundingBox()).toEqual(await image.boundingBox())
        expect(await link.getAttribute('href')).toBe('/@owner/other/2')
        await translationMark(page).button.click()
        await layer.waitFor({ state: 'detached' })
        expect(await loaded()).toBe(TEST_ORIGIN + original)
        expect(await named()).toEqual(names('Other'))
        await expect.poll(() => heading.allTextContents()).toEqual([body])
        await translationMark(page).button.click()
        await layer.waitFor()
        expect(await named()).toEqual(theirs)
      } finally {
        gate.resolve()
        taken.resolve()
      }
    })
  }, 30_000)
}
