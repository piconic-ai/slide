import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { OWNER_ID, seedPublic, TEST_ORIGIN } from '../publication/test-support'
import { stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
import {
  english,
  original,
  readingTranslationTests,
} from './test-reading-translation'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const url = TEST_ORIGIN + '/@owner?lang='
const endpoint = '**/api/public/translations/titles'
const cards = '.deck-grid .deck-card'
const held = cards + '[data-translation-hold]'
const notice = '.published [data-viewer-translation] .viewer-notice'
const count = 48
const title = (n: number) =>
  original('冬の星空を観察するための天体望遠鏡の使い方', n)
const originals = Array.from({ length: count }, (_, i) => title(i + 1))

beforeAll(async () => {
  await seedSlides('start', '123', 1)
  for (const [i, name] of originals.entries())
    await seedPublic(db, 'sky-' + (i + 1), count + 1 - i, name)
})

const pairs = (page: Page) =>
  page
    .locator(cards)
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('.deck-name')?.textContent,
        row.querySelector('.deck-cover-name')?.textContent,
      ]),
    )

const positions = (page: Page) =>
  page.locator(cards).evaluateAll((rows) =>
    rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return [rect.x + scrollX, rect.y + scrollY]
    }),
  )

function sample(card: Element) {
  const opacity = (selector: string) =>
    getComputedStyle(card.querySelector(selector)!).opacity
  const cover = getComputedStyle(card.querySelector('.deck-cover')!)
  return {
    name: opacity('.deck-name'),
    cover: opacity('.deck-cover-name'),
    background: cover.backgroundColor,
  }
}

async function scroll(page: Page, y: number) {
  await page.evaluate(async (top) => {
    window.scrollTo({ top, behavior: 'instant' })
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    )
  }, y)
}

async function openProfile(page: Page, lang = 'en') {
  await page.route('**/covers/**', (route) => route.abort())
  const response = await page.goto(url + lang)
  await stylesApplied(page)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  return response!.text()
}

const restored = [...originals, '123'].map((name) => [name, name])

// Catch a flash or a split update that the final pair alone would miss.
function watchCard({ index, original }: { index: number; original: string }) {
  const failures: string[] = []
  Object.assign(window, { failures, sampled: false })
  function tick() {
    const card = document.querySelectorAll('.deck-grid .deck-card')[index]
    const name = card?.querySelector('.deck-name')
    const cover = card?.querySelector('.deck-cover-name')
    const rect = card?.getBoundingClientRect()
    if (name && cover && rect.bottom > 0 && rect.top < innerHeight) {
      Object.assign(window, { sampled: true })
      if (name.textContent !== cover.textContent) failures.push('split')
      if (name.textContent !== original) return
      if ([name, cover].some((el) => getComputedStyle(el).opacity !== '0'))
        failures.push('original')
      const face = getComputedStyle(cover.parentElement!).backgroundColor
      if (face === 'rgb(0, 0, 0)') failures.push('black')
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

async function checkFrames(page: Page) {
  const frames = () =>
    page.evaluate(() => {
      const { sampled, failures } = window as unknown as {
        sampled: boolean
        failures: string[]
      }
      return { sampled, failures }
    })
  await expect.poll(frames).toEqual({ sampled: true, failures: [] })
}

for (const width of [390, 1280]) {
  test(`F50-AC134 F50-AC136 F50-AC137 F50-AC138 F50-AC140 F50-AC141: Given a ${width}px profile, When nearby titles translate and the reader chooses originals, Then both copies stay aligned, pending requests stop and reload translates again`, () =>
    withReader('start', async (page, model) => {
      await page.setViewportSize({ width, height: 844 })
      await page.addInitScript(watchCard, { index: 0, original: title(1) })
      model.open()
      const batches: string[][] = []
      const first = Promise.withResolvers<void>()
      const late = Promise.withResolvers<void>()
      await page.route(endpoint, async (route) => {
        const { items } = route.request().postDataJSON()
        batches.push(items.map((item: { title: string }) => item.title))
        if (batches.length === 1) await first.promise
        if (batches.length === 2) await late.promise
        await route.fallback()
      })
      const html = await openProfile(page)
      expect(html).toContain(title(1))
      expect(html).not.toContain(english(1))
      const tab = await page.title()
      const before = await positions(page)
      const near = before.filter(([, y]) => y <= 2 * 844).length
      expect(near).toBeGreaterThan(1)
      expect(near).toBeLessThan(count)
      await expect.poll(() => batches).toEqual([originals.slice(0, near)])
      const button = page.getByRole('button', { name: 'Show original' })
      expect(await button.count()).toBe(0)
      const card = page.locator(cards).first()
      const pending = await card.evaluate(sample)
      expect(pending).toMatchObject({ name: '0', cover: '0' })
      first.resolve()
      const translated = originals
        .slice(0, near)
        .map((_, i) => [english(i + 1), english(i + 1)])
      await expect
        .poll(async () => (await pairs(page)).slice(0, near))
        .toEqual(translated)
      await button.waitFor()
      await checkFrames(page)
      expect(await page.locator(notice).count()).toBe(1)
      expect(await page.locator(notice).innerText()).toContain(
        'Auto-translated',
      )
      const shown = await card.evaluate(sample)
      expect(shown).toMatchObject({ name: '1', cover: '1' })
      expect(shown.background).not.toBe(pending.background)
      expect(await page.title()).toBe(tab)
      expect(await positions(page)).toEqual(before)

      await page.evaluate(watchCard, { index: near, original: originals[near] })
      await scroll(page, before[near][1])
      await expect.poll(() => batches.length).toBe(2)
      expect(batches[1]).toContain(originals[near])
      await checkFrames(page)
      expect(await page.locator(held).count()).toBeGreaterThan(0)
      await scroll(page, 0)
      const aborted = page.waitForEvent('requestfailed', (request) =>
        request.url().endsWith('/api/public/translations/titles'),
      )
      await button.click()
      late.resolve()
      await aborted
      expect(
        await card
          .locator('a.card-title')
          .evaluate((link) => link === document.activeElement),
      ).toBe(true)
      await expect.poll(() => pairs(page)).toEqual(restored)
      expect(await page.locator(held).count()).toBe(0)
      expect(await button.count()).toBe(0)
      expect(await positions(page)).toEqual(before)
      await scroll(page, before[count - 1][1])
      expect(await pairs(page)).toEqual(restored)
      expect(batches).toHaveLength(2)
      await scroll(page, 0)
      await page.reload()
      await expect
        .poll(async () => (await pairs(page))[0])
        .toEqual(translated[0])
      await button.waitFor()
    }))
}

test.each(['same language', 'author opt-out'])(
  'F50-AC135: Given %s, When scrolling the profile, Then no titles are held or requested',
  async (kind) => {
    const stopped = kind === 'author opt-out'
    if (stopped) await setTranslationAllowed(db, OWNER_ID, false, 1)
    try {
      await withReader('start', async (page, model, posts) => {
        model.open()
        await openProfile(page, stopped ? 'en' : 'ja')
        await scroll(page, (await positions(page))[count - 1][1])
        expect(await pairs(page)).toEqual(restored)
        expect(await page.locator(held).count()).toBe(0)
        expect(await page.locator(notice).count()).toBe(0)
        expect(
          posts.requests.filter((r) => r.url().endsWith('/titles')),
        ).toHaveLength(0)
      })
    } finally {
      if (stopped) await setTranslationAllowed(db, OWNER_ID, true, 2)
    }
  },
)

test('F50-AC139: Given a held batch, When the POST fails, Then all originals appear before the deadline', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(new Date(60_000))
    const gate = Promise.withResolvers<void>()
    await page.route(endpoint, async (route) => {
      await gate.promise
      await route.abort()
    })
    const asked = page.waitForRequest(endpoint)
    await openProfile(page)
    await page.clock.runFor(1)
    await asked
    expect(await page.locator(held).count()).toBeGreaterThan(1)
    gate.resolve()
    await expect.poll(() => page.locator(held).count()).toBe(0)
    expect(await pairs(page)).toEqual(restored)
    expect(await page.locator(notice).isVisible()).toBe(false)
  }))

test('F50-AC139: Given a held batch, When translations arrive after four seconds, Then visible originals change to translations without another hold', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(new Date(60_000))
    const gate = Promise.withResolvers<void>()
    await page.route(endpoint, async (route) => {
      await gate.promise
      await route.fallback()
    })
    const asked = page.waitForRequest(endpoint)
    await openProfile(page)
    await page.clock.runFor(1)
    await asked
    const card = page.locator(cards).first()
    expect(await card.evaluate(sample)).toMatchObject({ name: '0', cover: '0' })
    await page.clock.runFor(4001)
    expect((await pairs(page))[0]).toEqual(restored[0])
    expect(await card.evaluate(sample)).toMatchObject({ name: '1', cover: '1' })
    await card.evaluate((row) => {
      const observer = new MutationObserver(() =>
        row.setAttribute('data-held-again', ''),
      )
      observer.observe(row, { attributeFilter: ['data-translation-hold'] })
    })
    gate.resolve()
    await expect
      .poll(async () => (await pairs(page))[0])
      .toEqual([english(1), english(1)])
    expect(await card.getAttribute('data-held-again')).toBeNull()
    expect(await card.evaluate(sample)).toMatchObject({ name: '1', cover: '1' })
  }))

test('F50-AC139: Given blocked scripts, When the four-second animations end, Then CSS restores both titles and the cover background', () =>
  withReader('start', async (page, model) => {
    model.open()
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'script'
        ? route.abort()
        : route.fallback(),
    )
    await openProfile(page)
    const card = page.locator(held).first()
    const pending = await card.evaluate(sample)
    expect(pending).toMatchObject({ name: '0', cover: '0' })
    const seek = (time: number) =>
      card.evaluate((row, ms) => {
        for (const animation of row.getAnimations({ subtree: true })) {
          animation.pause()
          animation.currentTime = ms
        }
      }, time)
    await seek(3999)
    expect(await card.evaluate(sample)).toEqual(pending)
    await seek(4000)
    const released = await card.evaluate(sample)
    expect(released).toMatchObject({ name: '1', cover: '1' })
    expect(released.background).not.toBe(pending.background)
  }))
