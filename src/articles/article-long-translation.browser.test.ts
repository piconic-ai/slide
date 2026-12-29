import { expectMark, translationMark } from '../share/test-viewer-stream'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { stylesApplied } from '../test-page-ready'
import { keepArticle } from './store'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const title = '星の観察'
const slug = 'night-sky'
const failed = 2
// Forty short paragraphs fill one batch and extend beyond two screen heights.
const size = 40
const batches = Array.from({ length: 5 }, (_, i) =>
  Array.from({ length: size }, (_, j) => '星空の記録 ' + (i * size + j + 1)),
)
const answers = batches.map((batch) =>
  batch.map((text) => text.replace('星空の記録', 'Sky notes')),
)
const paragraphs = '.article-text > p'

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides(slug, title, 4)
  await expect(
    keepArticle(db, {
      deckId: slug,
      body: batches.flat().join('\n\n'),
      status: 'published',
      citations: [],
      now: 5,
    }),
  ).resolves.toBe('kept')
})

type Paints = { originals: number[]; translations: number[] }
type Observed = Window & { paints: Paints }

function watchArticle(size: number) {
  if (window !== top) return
  const paints: Paints = { originals: [], translations: [] }
  Object.assign(window, { paints })
  function tick() {
    document.querySelectorAll('.article-text > p').forEach((p, i) => {
      const el = p.querySelector('[data-article-piece]') ?? p
      const { top, bottom } = el.getBoundingClientRect()
      if (bottom <= 0 || top >= innerHeight) return
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
        return
      const seen = el.textContent?.startsWith('星空の記録')
        ? paints.originals
        : paints.translations
      const batch = Math.floor(i / size)
      if (!seen.includes(batch)) seen.push(batch)
    })
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const paints = (page: Page) =>
  page.evaluate(() => (window as unknown as Observed).paints)

async function gateArticle(page: Page) {
  const gates = batches.map(() => Promise.withResolvers<void>())
  const requests: string[][] = []
  await page.route('**/api/public/translations/**', async (route) => {
    const { texts } = route.request().postDataJSON() as { texts: string[] }
    if (texts.length === 1 && texts[0] === title)
      return route.fulfill({ json: { translated: true, texts: ['Stars'] } })
    if (texts.length === 1 && / 第\d+章$/.test(texts[0]))
      return route.fallback()
    const index = requests.length
    requests.push(texts)
    if (!gates[index]) return route.abort()
    await gates[index].promise
    if (index === failed) return route.fulfill({ status: 503 })
    await route.fulfill({ json: { translated: true, texts: answers[index] } })
  })
  return {
    requests,
    open: (i: number) => gates[i].resolve(),
    finish: () => gates.forEach((gate) => gate.resolve()),
  }
}

async function position(page: Page, index: number, screens: number) {
  const first = page.locator(paragraphs).nth(index * size)
  await first.evaluate(async (el, screens) => {
    window.scrollBy(0, el.getBoundingClientRect().top - screens * innerHeight)
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }, screens)
}

async function approach(page: Page, index: number) {
  const first = page.locator(paragraphs).nth(index * size)
  expect(
    await first.evaluate(
      (el) => el.getBoundingClientRect().top > 2 * innerHeight,
    ),
  ).toBe(true)
  await position(page, index, 1.5)
  await first.locator('[data-article-piece][data-translation-hold]').waitFor({
    state: 'attached',
  })
}

function positions(page: Page) {
  return page.evaluate(() => {
    const article = document
      .querySelector('.article-text')!
      .getBoundingClientRect()
    const top = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect().top + scrollY
    return [
      top('#deck'),
      top('.viewer-page-controls'),
      ...[
        '[data-translation-mark]',
        '.viewer-page-controls',
        '.viewer-title',
        '.stage',
      ].flatMap((selector) => {
        const { x, y, width, height } = document
          .querySelector(selector)!
          .getBoundingClientRect()
        return [x, y + scrollY, width, height]
      }),
      top('.viewer-title h1'),
      article.top + scrollY,
      article.bottom + scrollY,
    ]
  })
}

async function readBatch(
  page: Page,
  gate: Awaited<ReturnType<typeof gateArticle>>,
  index: number,
) {
  const expected = batches.slice(0, index + 1)
  await expect.poll(() => gate.requests).toEqual(expected)
  await position(page, index, 0.2)
  const first = page.locator(paragraphs).nth(index * size)
  await expect
    .poll(() =>
      first.locator('span').evaluate((el) => getComputedStyle(el).opacity),
    )
    .toBe('0')
  // A second eligible batch must wait even though its hold has already begun.
  if (index === 0) await approach(page, 1)
  const before = await paints(page)
  expect(before.originals).toEqual(index > failed ? [failed] : [])
  const start = await positions(page)
  expect(gate.requests).toEqual(expected)
  gate.open(index)
  const shown = index === failed ? 'originals' : 'translations'
  await expect.poll(async () => (await paints(page))[shown]).toContain(index)
  const movement = (await positions(page)).map((y, i) => y - start[i])
  console.log('F50-AC119', {
    width: page.viewportSize()?.width,
    index,
    movement,
  })
  const texts = await page.locator(paragraphs).allTextContents()
  expect(texts.slice(index * size, (index + 1) * size)).toEqual(
    index === failed ? batches[index] : answers[index],
  )
  if (index > 0) expect(gate.requests).toEqual(expected)
}

for (const width of [390, 1280]) {
  test(
    'F50-AC94 F50-AC109 F50-AC110 F50-AC111 F50-AC114 F50-AC116 F50-AC119: Given a long Japanese article at ' +
      width +
      'px, When scrolling past a failed batch, Then nearby batches translate serially without flashing and turning off the mark restores every paragraph',
    () =>
      withReader('start', async (page, model) => {
        model.open()
        await page.setViewportSize({ width, height: 844 })
        await page.addInitScript(watchArticle, size)
        const gate = await gateArticle(page)
        try {
          const response = await page.goto(
            TEST_ORIGIN + '/@owner/' + slug + '?lang=en',
          )
          await stylesApplied(page)
          const source = await page.evaluate(
            (html) => {
              const doc = new DOMParser().parseFromString(html, 'text/html')
              return Array.from(
                doc.querySelectorAll('.article-text > p'),
                (p) => p.textContent,
              )
            },
            await response!.text(),
          )
          expect(source).toEqual(batches.flat())
          for (let i = 0; i < batches.length; i++) {
            if (i > 1) await approach(page, i)
            await readBatch(page, gate, i)
          }
          expect((await paints(page)).originals).toEqual([failed])
          expect(await page.locator(paragraphs).allTextContents()).toEqual(
            answers.flatMap((texts, i) => (i === failed ? batches[i] : texts)),
          )
          const mark = translationMark(page)
          await expectMark(page, 'on')
          await mark.button.click()
          await expect
            .poll(() => page.locator(paragraphs).allTextContents())
            .toEqual(batches.flat())
          expect(gate.requests).toEqual(batches)
        } finally {
          gate.finish()
        }
      }),
  )
}
