import { expectMark, translationMark } from './test-viewer-stream'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { deployments } from '../db/schema'
import { TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import { readingTranslationTests } from './test-reading-translation'
import { readOn } from './test-slides-first'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const title = '星の観察'
const description = '冬の夜空を見上げる。\n星を探す。'
const translation = 'Look up at the winter sky. Find the stars. <b>x</b>'
const heading = '.viewer-title h1'
const paragraph = '.viewer-description'
const url = (slug: string) => `${TEST_ORIGIN}/@owner/${slug}?lang=en`

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('stars', title, 1)
  await seedSlides('empty', title, 1)
  for (const slug of ['stars', 'empty']) {
    await drizzle(db)
      .update(deployments)
      .set({ description: slug === 'stars' ? description : null })
      .where(eq(deployments.deck_id, slug))
  }
})

type Observed = Window & { descriptionPaints: string[] }

// Observe paints from before hydration, including the first frame with text.
function observeDescription() {
  if (window !== top) return
  const paints: string[] = []
  Object.assign(window, { descriptionPaints: paints })
  function tick() {
    const p = document.querySelector('.viewer-description')
    for (let el = p; el; el = el.parentElement) {
      const css = getComputedStyle(el)
      if (css.backgroundColor === 'rgb(0, 0, 0)' && css.opacity !== '0')
        paints.push('black')
    }
    const seen = { checkOpacity: true, checkVisibilityCSS: true }
    // On a phone its place is not seen before its reader goes on (F03-AC285).
    if (p?.closest('.slide-about')?.checkVisibility(seen))
      paints.push(p.checkVisibility(seen) ? (p.textContent ?? '') : 'hidden')
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

async function gateText(page: Page) {
  const name = Promise.withResolvers<void>()
  const detail = Promise.withResolvers<void>()
  const requests: string[][] = []
  await page.route('**/api/public/translations/**', async (route) => {
    const { texts } = route.request().postDataJSON()
    if (texts[0] !== title && texts[0] !== description) return route.fallback()
    requests.push(texts)
    const isTitle = texts[0] === title
    await (isTitle ? name.promise : detail.promise)
    await route.fulfill({
      json: { translated: true, texts: [isTitle ? 'Stargazing' : translation] },
    })
  })
  return { name, detail, requests }
}

async function originalMetadata(page: Page, html: string) {
  return page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'text/html')
    return [
      doc.querySelector('.viewer-description')?.textContent,
      doc.querySelector('meta[name="description"]')?.getAttribute('content'),
      doc
        .querySelector('meta[property="og:description"]')
        ?.getAttribute('content'),
    ]
  }, html)
}

test.each([390, 1280])(
  'F50-AC100 F50-AC104 F50-AC115 F50-AC116 F50-AC119 F50-AC289: Given a %ipx viewer, When the title arrives first, Then the description is there in its own words until it shows literal markup, metadata stays original and both texts can be restored',
  (width) =>
    withReader('start', async (page, model) => {
      model.open()
      await page.setViewportSize({ width, height: 844 })
      await page.clock.install({ time: 0 })
      await page.clock.pauseAt(new Date(60_000))
      await page.addInitScript(observeDescription)
      const gate = await gateText(page)
      const response = await page.goto(url('stars'))
      if (!response) throw new Error('Missing viewer response')
      await stylesApplied(page)
      await expect.poll(() => gate.requests.length).toBe(2)
      if (width === 390) await readOn(page)
      expect(gate.requests).toContainEqual([description])
      expect(gate.requests).toContainEqual([title])
      const p = page.locator(paragraph)
      const h = page.locator(heading)
      await page.clock.runFor(1000)
      gate.name.resolve()
      await expect.poll(() => h.textContent()).toBe('Stargazing')
      await page.clock.runFor(1000)
      expect(await p.textContent()).toBe(description)
      const mark = translationMark(page)
      await expectMark(page, 'on')
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      const bounds = () =>
        page.evaluate(() => {
          const selectors = [
            '#deck',
            '.viewer-page-controls',
            '[data-translation-mark]',
            '.viewer-page-controls',
            '.viewer-title',
            '.stage',
            '.viewer-title h1',
          ]
          return selectors.map((selector) => {
            const node = document.querySelector(selector)!
            const { x, y, width, height } = node.getBoundingClientRect()
            return [x, y, width, height]
          })
        })
      const before = await bounds()
      gate.detail.resolve()
      await expect.poll(() => p.textContent()).toBe(translation)
      expect(await p.evaluate((el) => el.childElementCount)).toBe(0)
      await page.clock.resume()
      const paints = () =>
        page.evaluate(() => (window as unknown as Observed).descriptionPaints)
      await expect.poll(async () => (await paints()).at(-1)).toBe(translation)
      const seen = (await paints()).filter(
        (text, i, all) => text !== all[i - 1],
      )
      expect(seen).toEqual([description, translation])
      expect(await bounds()).toEqual(before)
      expect(await originalMetadata(page, await response.text())).toEqual([
        description,
        description,
        description,
      ])
      await mark.button.click()
      await expect.poll(() => p.textContent()).toBe(description)
      await expect.poll(() => h.textContent()).toBe(title)
    }),
)

test('F50-AC101: Given no description, When opening in English, Then only the title among the two fields is requested and translated', () =>
  withReader('start', async (page, model) => {
    model.open()
    const gate = await gateText(page)
    gate.name.resolve()
    await page.goto(url('empty'))
    await expect
      .poll(() => page.locator(heading).textContent())
      .toBe('Stargazing')
    expect(await page.locator(paragraph).count()).toBe(0)
    expect(gate.requests).toEqual([[title]])
  }))
