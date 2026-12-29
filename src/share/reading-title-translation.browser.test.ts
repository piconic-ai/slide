import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import {
  english,
  openReading,
  readingTranslationTests,
} from './test-reading-translation'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'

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

    const button = page
      .locator('.reading-screen')
      .getByRole('button', { name: 'Automatic translation', exact: true })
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

async function pendingTitle(page: Page) {
  const gate = Promise.withResolvers<'success' | 'failure'>()
  const requests: string[][] = []
  await page.route('**/api/public/translations/**', async (route) => {
    const { texts } = route.request().postDataJSON()
    if (!texts.includes(original)) return route.fallback()
    requests.push(texts)
    if ((await gate.promise) === 'failure') return route.abort()
    await route.fulfill({ json: { translated: true, texts: [translated] } })
  })
  await page.goto(TEST_ORIGIN + '/@owner/winter?lang=en')
  await stylesApplied(page)
  await expect.poll(() => requests.length).toBe(1)
  return { answer: gate.resolve, requests }
}

test('F50-AC97 F50-AC114: Given a held title and a changed tab title, When the request fails and only the hold is removed, Then the header shows the original before four seconds', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(new Date(60_000))
    const { answer } = await pendingTitle(page)
    const heading = page.locator('.viewer-title h1')
    // The CSS timeline runs independently of the Playwright clock.
    await heading.evaluate((el) => {
      for (const animation of el.getAnimations()) animation.pause()
    })
    await reopenReading(page)
    const title = page.locator('.reading-title')
    expect(await title.isVisible()).toBe(false)
    // A stale tab prevents even a same-text assignment from replacing the
    // heading's text node and delivering a childList notification.
    const sameNode = await heading.evaluateHandle((el) => {
      document.title = 'Another tab title'
      const first = el.firstChild
      return () => el.firstChild === first
    })
    answer('failure')
    await expect.poll(() => heading.getAttribute(HOLD_ATTRIBUTE)).toBeNull()
    expect(await sameNode.evaluate((check) => check())).toBe(true)
    expect(await title.isVisible()).toBe(true)
    expect(await title.textContent()).toBe(original)
  }))

test('F50-AC97 F50-AC112 F50-AC113: Given a pending title past four seconds, When vertical reading opens and the answer arrives late, Then the original is visible from the first frame and changes to the translation without hiding', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.clock.install()
    const { answer } = await pendingTitle(page)
    const heading = page.locator('.viewer-title h1')
    expect(await heading.getAttribute(HOLD_ATTRIBUTE)).not.toBeNull()
    await page.clock.runFor(4001)
    expect(await heading.getAttribute(HOLD_ATTRIBUTE)).toBeNull()
    const probe = await page.evaluateHandle(watchHeader)
    const samples = () => probe.evaluate((read) => read())
    const lastVisible = async () => (await samples()).visible.at(-1)
    await reopenReading(page)
    await expect.poll(lastVisible).toBe(original)
    answer('success')
    await titles(page, translated)
    await expect.poll(lastVisible).toBe(translated)
    const { paints, visible } = await samples()
    expect(visible).toHaveLength(paints)
  }))

test('F50-AC97 F50-AC116 F50-AC117 F50-AC118: Given a translated title, When Show original is chosen in fullscreen and automatic translation resumes in vertical reading, Then the header restores the cached translation without another title request', () =>
  withReader('start', async (page, model) => {
    model.open()
    const { answer, requests } = await pendingTitle(page)
    answer('success')
    await titles(page, translated)
    const slide = page.frameLocator('iframe#deck').locator('svg.current h1')
    await expect.poll(() => slide.textContent()).toBe(english(1))
    await reopenReading(page)
    await page.locator('.reading-header .reading-switch').click()
    const screen = page.locator('.fullscreen-screen')
    const menu = screen.locator('.fullscreen-menu-button')
    await menu.click()
    await screen.getByRole('menuitem', { name: 'Show original' }).click()
    await titles(page, original)
    await menu.click()
    await screen
      .getByRole('menuitem', { name: 'Switch to vertical reading' })
      .click()
    const title = page.locator('.reading-title')
    await title.waitFor({ state: 'visible' })
    await titles(page, original)
    await page
      .locator('.reading-screen')
      .getByRole('button', { name: 'Automatic translation', exact: true })
      .click()
    await titles(page, translated)
    expect(await title.isVisible()).toBe(true)
    expect(requests).toEqual([[original]])
  }))
