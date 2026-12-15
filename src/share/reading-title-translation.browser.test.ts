import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import {
  openReading,
  readingTranslationTests,
} from './test-reading-translation'

const { seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const original = '冬の星空'
const translated = '<b>Stargazing</b> on a clear winter night in the mountains'
const suffix = ' - @owner - slide.community'

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('winter', original, 4)
})

// Catch a visible original on the first open frame and transient shifts that
// comparing just the final rectangles would miss.
function watchHeader() {
  const header = document.querySelector('.reading-header')!
  const title = header.querySelector('.reading-title')!
  const nodes = header.querySelectorAll(
    '.reading-title, .reading-back, .reading-switch, .reading-translation-slot, .reading-translation-button',
  )
  const baseline = new Map<Element, number[]>()
  const visible: string[] = []
  let paints = 0
  let maximum = 0
  function measure(node: Element) {
    const { x, y, width, height } = node.getBoundingClientRect()
    if (!width || !height) return
    const rect = [x, y, width, height]
    const first = baseline.get(node)
    if (!first) return baseline.set(node, rect)
    rect.forEach((value, i) => {
      maximum = Math.max(maximum, Math.abs(value - first[i]))
    })
  }
  function tick() {
    if (header.getBoundingClientRect().height) {
      paints++
      nodes.forEach(measure)
      if (
        title.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        visible.push(title.textContent ?? '')
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  return () => ({ paints, visible, maximum, measured: baseline.size })
}

async function titles(page: Page, text: string) {
  await expect
    .poll(() =>
      page.evaluate(() => [
        document.querySelector('.reading-title')?.textContent,
        document.querySelector('.viewer-title h1')?.textContent,
        document.title,
      ]),
    )
    .toEqual([text, text, text + suffix])
}

async function closeReading(page: Page) {
  await page.locator('.reading-back').click()
  await page.locator('.reading-screen').waitFor({ state: 'hidden' })
}

async function reopenReading(page: Page) {
  await page
    .getByRole('button', { name: 'Vertical reading', exact: true })
    .click()
  await page.locator('.reading-screen').waitFor({ state: 'visible' })
}

test('F50-AC97 F50-AC111 F50-AC115 F50-AC116 F50-AC117 F50-AC118 F50-AC119 F49-AC60 F49-AC61 F49-AC62 F49-AC64 F49-AC66: Given a delayed long title, When opening vertical reading and switching twice across views, Then one answer appears without a flash and the single-line header stays fixed', () =>
  withReader('start', async (page, model) => {
    await page.clock.install()
    model.open()
    const gate = Promise.withResolvers<void>()
    const requests: string[][] = []
    await page.route('**/api/public/translations/**', async (route) => {
      const { texts } = route.request().postDataJSON()
      if (!texts.includes(original)) return route.fallback()
      requests.push(texts)
      await gate.promise
      await route.fulfill({ json: { translated: true, texts: [translated] } })
    })
    await page.goto(TEST_ORIGIN + '/@owner/winter?lang=en')
    await stylesApplied(page)
    await expect.poll(() => requests.length).toBe(1)
    const probe = await page.evaluateHandle(watchHeader)
    const samples = () => probe.evaluate((read) => read())
    const lastVisible = async () => (await samples()).visible.at(-1)
    await openReading(page, 4)
    await page.clock.runFor(2000)
    const waiting = await samples()
    expect(waiting.paints).toBeGreaterThan(0)
    expect(waiting.visible).toEqual([])
    gate.resolve()
    await titles(page, translated)
    await expect.poll(lastVisible).toBe(translated)
    expect(new Set((await samples()).visible)).toEqual(new Set([translated]))
    const title = page.locator('.reading-title')
    expect(
      await title.evaluate((el) => {
        const css = getComputedStyle(el)
        return [
          css.whiteSpace,
          css.textOverflow,
          css.overflow,
          el.scrollWidth > el.clientWidth,
          el.childElementCount,
        ]
      }),
    ).toEqual(['nowrap', 'ellipsis', 'hidden', true, 0])

    const button = page.getByRole('button', {
      name: 'Automatic translation',
      exact: true,
    })
    expect(await button.boundingBox()).toMatchObject({ width: 44, height: 44 })
    await button.click()
    await titles(page, original)
    await expect.poll(lastVisible).toBe(original)
    await closeReading(page)
    await titles(page, original)
    await reopenReading(page)
    expect(await button.getAttribute('aria-pressed')).toBe('false')
    await titles(page, original)
    await button.click()
    await titles(page, translated)
    await expect.poll(lastVisible).toBe(translated)
    expect(await button.getAttribute('aria-pressed')).toBe('true')
    await closeReading(page)
    await titles(page, translated)
    await reopenReading(page)
    await titles(page, translated)
    expect(await samples()).toMatchObject({ maximum: 0, measured: 5 })
    expect(requests).toEqual([[original]])
  }))
