import { expectMark, translationMark } from './test-viewer-stream'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { deployments } from '../db/schema'
import { OWNER_ID, TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { saveLinkedTranslation } from '../translations/deck-link-store'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import {
  english,
  openReading,
  original,
  readingTranslationTests,
} from './test-reading-translation'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const title = '星の観察'
const description = '冬の夜空を見上げる'
const translation = 'Stargazing'
const suffix = ' - @owner - slide.community'
const heading = '.viewer-title h1'
const endpoint = '**/api/public/translations/**'
const url = (slug: string, lang = 'en') =>
  `${TEST_ORIGIN}/@owner/${slug}?lang=${lang}`
const rename = (slug: string, name: string | null) =>
  drizzle(db)
    .update(deployments)
    .set({ title: name })
    .where(eq(deployments.deck_id, slug))

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  await seedSlides('stars', title, 4)
  await seedSlides('fallback', '月', 1)
  await seedSlides('reuse', '空', 1)
  await seedSlides('kept', '海の観察', 1)
  await rename('fallback', null)
  await rename('reuse', original('空', 1))
  await drizzle(db)
    .update(deployments)
    .set({ description })
    .where(eq(deployments.deck_id, 'stars'))
})

function sample() {
  const h = document.querySelector('.viewer-title h1')
  if (!h) return
  const css = getComputedStyle(h)
  const { opacity, color } = css
  const visible =
    h.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    !/^rgba\(.*, 0\)$/.test(color)
  let black = false
  for (let el: Element | null = h; el; el = el.parentElement) {
    const style = getComputedStyle(el)
    if (style.backgroundColor === 'rgb(0, 0, 0)' && style.opacity !== '0')
      black = true
  }
  return {
    text: h.textContent,
    held: h.hasAttribute('data-translation-hold'),
    opacity,
    color,
    visible,
    black,
  }
}

type Paint = NonNullable<ReturnType<typeof sample>>
type Observed = Window & { paints: Paint[] }
const paints = (page: Page) =>
  page.evaluate(() => (window as unknown as Observed).paints)

const main = (page: Page) =>
  page.frameLocator('#deck').locator('svg.current h1')

async function titles(page: Page, text: string) {
  await expect
    .poll(() =>
      page.evaluate(
        (selector) => [
          document.querySelector(selector)?.textContent,
          document.title,
        ],
        heading,
      ),
    )
    .toEqual([text, text + suffix])
}

// Install probes before navigating to the measured deck. The shared helper
// already navigated to the bootstrap deck when it hands us the page.
function reader(use: (page: Page, requests: string[][]) => Promise<void>) {
  return withReader('start', async (page, model) => {
    model.open()
    const requests: string[][] = []
    page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        request.url().includes('/api/public/translations/')
      )
        requests.push(request.postDataJSON().texts)
    })
    await page.addInitScript(`if (window === top) {
      window.paints = []
      const sample = ${sample.toString()}
      function tick() {
        const paint = sample()
        if (paint) window.paints.push(paint)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    }`)
    await use(page, requests)
  })
}

// Gate only the title. The slide still goes through the shared fake model.
async function gateTitle(page: Page, texts = [translation]) {
  const gate = Promise.withResolvers<void>()
  const asked = Promise.withResolvers<void>()
  await page.route(endpoint, async (route) => {
    if (route.request().postDataJSON().texts[0] !== title)
      return route.fallback()
    asked.resolve()
    await gate.promise
    if (!texts.length) return route.abort()
    await route.fulfill({ json: { translated: true, texts } })
  })
  return { open: gate.resolve, asked: asked.promise }
}

async function painted(page: Page, text: string) {
  await titles(page, text)
  await page.waitForFunction((name) => {
    const last = (window as unknown as Observed).paints.at(-1)
    return last?.text === name && last.visible
  }, text)
  return paints(page)
}

test.each([0, 2000])(
  'F50-AC94 F50-AC95 F50-AC96 F50-AC104 F50-AC111: Given a Japanese title, When English arrives after %i ms, Then both titles change without a flash or black surface and the HTML stays original',
  (delay) =>
    reader(async (page) => {
      await page.clock.install()
      const gate = await gateTitle(page)
      if (!delay) gate.open()
      const response = await page.goto(url('stars'))
      if (!response) throw new Error('Missing viewer response')
      await gate.asked
      if (delay) {
        await page.clock.runFor(delay)
        expect(await page.evaluate(sample)).toMatchObject({
          held: true,
          visible: false,
        })
        expect(await page.title()).toBe(title + suffix)
        gate.open()
      }
      const frames = await painted(page, translation)
      expect(
        frames.filter((f) => f.black || (f.visible && f.text === title)),
      ).toEqual([])
      const html = await response.text()
      const metadata = await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html')
        const meta = (selector: string) =>
          doc.querySelector(selector)?.getAttribute('content')
        return [
          doc.title,
          doc.querySelector('h1')?.textContent,
          meta('meta[property="og:title"]'),
          meta('meta[name="description"]'),
        ]
      }, html)
      expect(metadata).toEqual([title + suffix, title, title, description])
    }),
)

test('F50-AC112 F50-AC113: Given a held title, When the answer arrives after four seconds, Then the original appears first and never hides again', () =>
  reader(async (page) => {
    await page.clock.install()
    const gate = await gateTitle(page)
    await page.goto(url('stars'))
    await gate.asked
    expect(await page.evaluate(sample)).toMatchObject({
      held: true,
      visible: false,
    })
    await page.clock.fastForward(4001)
    const before = await painted(page, title)
    gate.open()
    const after = await painted(page, translation)
    const released = after.slice(before.length - 1)
    expect(released.filter((f) => !f.visible || f.held)).toEqual([])
  }))

test.each(['failure', 'count mismatch'])(
  'F50-AC114: Given a pending title, When the request ends in %s, Then the original returns before the deadline',
  (kind) =>
    reader(async (page) => {
      await page.clock.install({ time: 0 })
      await page.clock.pauseAt(new Date(60_000))
      const gate = await gateTitle(page, kind === 'failure' ? [] : ['A', 'B'])
      await page.goto(url('stars'))
      await gate.asked
      expect((await page.evaluate(sample))?.held).toBe(true)
      gate.open()
      await expect
        .poll(() => page.evaluate(sample))
        .toMatchObject({
          held: false,
          visible: true,
        })
      await titles(page, title)
    }),
)

test('F50-AC112: Given blocked application scripts, When the four-second CSS hold ends, Then the original is readable without client cleanup', () =>
  reader(async (page) => {
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'script'
        ? route.abort()
        : route.fallback(),
    )
    await page.goto(url('stars'))
    await stylesApplied(page)
    expect(await page.evaluate(sample)).toMatchObject({
      held: true,
      visible: false,
    })
    const end = await page.locator(heading).evaluate((h) => {
      const hold = h
        .getAnimations()
        .find(
          (a) =>
            a instanceof CSSAnimation &&
            a.animationName === 'translation-hold-release',
        )
      return hold?.effect?.getComputedTiming().endTime
    })
    expect(end).toBe(4000)
    await painted(page, title)
    expect((await page.evaluate(sample))?.held).toBe(true)
  }))

test('F50-AC116 F50-AC117 F50-AC118: Given translated titles, When choosing original, switching back in vertical reading and reloading from original, Then the slide and both titles follow the shared choice and reload in automatic mode', () =>
  reader(async (page) => {
    const gate = await gateTitle(page)
    gate.open()
    await page.goto(url('stars'))
    const check = async (translated: boolean) => {
      await titles(page, translated ? translation : title)
      await expect
        .poll(() => main(page).textContent())
        .toBe(translated ? english(1) : original(title, 1))
    }
    const mark = translationMark(page)
    await check(true)
    await expectMark(page, 'on')
    await mark.button.click()
    await check(false)
    await openReading(page, 4)
    await titles(page, title)
    await page
      .locator('.reading-screen')
      .getByRole('button', { name: 'Automatic translation' })
      .click()
    await titles(page, translation)
    await page.locator('.reading-back').click()
    await page.locator('.reading-screen').waitFor({ state: 'hidden' })
    await check(true)
    await expectMark(page, 'on')
    await mark.button.click()
    await check(false)
    await page.reload()
    await check(true)
  }))

test.each(['fallback', 'Japanese reader', 'disabled'])(
  'F50-AC98 F50-AC102 F50-AC103: Given %s, When opening the viewer, Then the first paint shows the original and no title request is made',
  async (kind) => {
    const disabled = kind === 'disabled'
    if (disabled) await setTranslationAllowed(db, OWNER_ID, false, 1)
    try {
      await reader(async (page, requests) => {
        const fallback = kind === 'fallback'
        const name = fallback ? 'fallback' : title
        // A Latin slug would pass the language check for a Japanese reader.
        const response = await page.goto(
          url(fallback ? name : 'stars', disabled ? 'en' : 'ja'),
        )
        const html = await response!.text()
        const tag = html.match(/<h1\b[^>]*>/)?.[0]
        expect(tag).toBeDefined()
        expect(tag).not.toContain('data-translation-hold')
        await main(page).waitFor()
        const frames = await painted(page, name)
        expect(
          frames.filter((f) => !f.visible || f.held || f.text !== name),
        ).toEqual([])
        expect(requests.flat()).not.toContain(name)
      })
    } finally {
      if (disabled) await setTranslationAllowed(db, OWNER_ID, true, 2)
    }
  },
)

function watchLayout() {
  const selectors = [
    '#deck',
    '.viewer-page-controls',
    '[data-translation-mark]',
    '.viewer-title h1',
    '.viewer-page-controls',
    '.viewer-title',
    '.stage',
    '.viewer-actions',
    '.viewer-author',
    '.viewer-description',
  ]
  const nodes = selectors.map((s) => document.querySelector(s)!)
  const bounds = () =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect()
      return [r.x, r.y, r.width, r.height]
    })
  const first = bounds()
  const max = nodes.map(() => 0)
  let active = true
  function tick() {
    bounds().forEach((rect, i) => {
      rect.forEach((value, j) => {
        max[i] = Math.max(max[i], Math.abs(value - first[i][j]))
      })
    })
    if (active) requestAnimationFrame(tick)
  }
  tick()
  return () => {
    active = false
    tick()
    const last = bounds()
    return {
      heightChange: last[3][3] - first[3][3],
      maximum: max.slice(0, 7),
      movement: Object.fromEntries(
        selectors.map((s, i) => [s, last[i][1] - first[i][1]]),
      ),
    }
  }
}

for (const width of [390, 1280]) {
  test.each([
    ['one line', translation],
    ['more lines', 'Observing the stars in the winter sky. '.repeat(6).trim()],
  ])(
    `F50-AC119: Given a ${width}px viewer, When the title takes %s, Then unchanged line count keeps rectangles fixed and extra lines only report movement without a zero-pixel assertion`,
    (kind, text) =>
      reader(async (page) => {
        await page.setViewportSize({ width, height: 844 })
        const gate = await gateTitle(page, [text])
        await page.goto(url('stars'))
        await gate.asked
        await stylesApplied(page)
        await expectMark(page, 'on')
        await page.evaluate(async () => {
          await document.fonts.ready
        })
        const stop = await page.evaluateHandle(watchLayout)
        gate.open()
        await painted(page, text)
        const result = await stop.evaluate((finish) => finish())
        if (kind === 'one line')
          expect(result.maximum).toEqual([0, 0, 0, 0, 0, 0, 0])
        else {
          console.log('F50-AC119', { width, ...result })
          expect(result.heightChange).toBeGreaterThan(0)
        }
      }),
  )
}

test('F50-AC99: Given a title identical to the first slide, When opening and then reloading after a rename, Then the first request is shared and the new title is requested separately', () =>
  reader(async (page, requests) => {
    const first = original('空', 1)
    const next = '星空 第2章'
    await page.goto(url('reuse'))
    await painted(page, english(1))
    await expect.poll(() => main(page).textContent()).toBe(english(1))
    expect(requests.filter((texts) => texts.includes(first))).toEqual([[first]])
    await rename('reuse', next)
    await page.reload()
    await painted(page, english(2))
    expect(requests.filter((texts) => texts.includes(next))).toEqual([[next]])
  }))

test('F50-AC285, F50-AC288: Given a title and a slide whose translations are kept, When the page is opened, Then every frame with the title has it translated, the slide is translated too, nothing is asked for, and the mark leads to the original and back', () =>
  reader(async (page, requests) => {
    const [own, kept] = ['海の観察', 'Watching the sea']
    const [{ seenIn }] = await drizzle(db)
      .select({ seenIn: deployments.id })
      .from(deployments)
      .where(eq(deployments.deck_id, 'kept'))
    for (const [sentence, text] of [
      [own, kept],
      [original(own, 1), english(1)],
    ]) {
      const key = await pageKeyOf({
        sentences: [sentence],
        target: 'en',
        version: TRANSLATION_VERSION,
      })
      const translation = { kind: 'translated', texts: [text] } as const
      const seen = { deploymentId: seenIn, pages: [1] }
      const link = { deckId: 'kept', seen, key, translation, now: 1 }
      await saveLinkedTranslation(db, link)
    }
    await page.goto(url('kept'))
    const frames = await painted(page, kept)
    expect(frames.filter((f) => !f.visible || f.text !== kept)).toEqual([])
    await expect.poll(() => main(page).textContent()).toBe(english(1))
    for (const [title, slide] of [
      [own, original(own, 1)],
      [kept, english(1)],
    ]) {
      await translationMark(page).button.click()
      await titles(page, title)
      await expect.poll(() => main(page).textContent()).toBe(slide)
    }
    expect(requests).toEqual([])
  }))
