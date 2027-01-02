import { expectMark, translationMark } from '../share/test-viewer-stream'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { wordsAtOnce } from '../share/test-slides-first'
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

/** The batches that were on screen translated, and those that were there and not seen. */
type Paints = { translations: number[]; hidden: string[] }
type Observed = Window & { paints: Paints }

function watchArticle(size: number) {
  if (window !== top) return
  const paints: Paints = { translations: [], hidden: [] }
  Object.assign(window, { paints })
  function tick() {
    document.querySelectorAll('.article-text > p').forEach((p, i) => {
      const el = p.querySelector('[data-article-piece]') ?? p
      const text = el.textContent ?? ''
      // While the page is still being read, its last paragraph may not have all its words yet.
      const isBeingRead =
        document.readyState === 'loading' &&
        !p.nextElementSibling &&
        text.length < '星空の記録'.length
      if (isBeingRead) return
      const { top, bottom } = el.getBoundingClientRect()
      if (bottom <= 0 || top >= innerHeight) return
      const isSeen = el.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
      })
      if (isSeen && text.startsWith('星空の記録')) return
      const batch = Math.floor(i / size)
      if (isSeen && text.startsWith('Sky notes')) {
        if (!paints.translations.includes(batch))
          paints.translations.push(batch)
        return
      }
      const found = `${batch}: ${document.readyState} ${p.outerHTML.slice(0, 200)}`
      if (!paints.hidden.includes(found)) paints.hidden.push(found)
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
  // A second eligible batch must wait.
  if (index === 0) await approach(page, 1)
  expect((await paints(page)).translations).not.toContain(index)
  const start = await positions(page)
  expect(gate.requests).toEqual(expected)
  const refusal =
    index === failed && page.waitForResponse((answer) => !answer.ok())
  gate.open(index)
  if (refusal) {
    await refusal
    // For it to be painted as the refusal leaves it.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    )
  }
  const last = page.locator(paragraphs).nth((index + 1) * size - 1)
  await expect
    .poll(() => last.textContent())
    .toBe((index === failed ? batches : answers)[index].at(-1))
  if (index !== failed)
    await expect
      .poll(async () => (await paints(page)).translations)
      .toContain(index)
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
    'F50-AC109 F50-AC110 F50-AC114 F50-AC116 F50-AC119 F50-AC286 F50-AC291: Given a long Japanese article at ' +
      width +
      'px, When scrolling past a failed batch, Then nearby batches translate serially, every paragraph is there all the while, and turning off the mark restores them',
    () =>
      withReader('start', async (page, model) => {
        model.open()
        await page.setViewportSize({ width, height: 844 })
        await page.addInitScript(watchArticle, size)
        await page.addInitScript(wordsAtOnce)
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
          expect((await paints(page)).hidden).toEqual([])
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
