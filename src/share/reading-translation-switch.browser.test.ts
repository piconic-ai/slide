import { expectMark } from './test-viewer-stream'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { expect as expectLocator } from 'playwright/test'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { deployments } from '../db/schema'
import { OWNER_ID } from '../publication/test-support'
import { pageReady, stylesApplied } from '../test-page-ready'
import { setTranslationAllowed } from '../translations/author-setting-store'
import { READING_TRANSLATION_STABLE_MS } from './reading-translation'
import {
  english,
  firstScreen,
  openReading,
  original,
  readingTranslationTests,
  type ReadingWindow,
  recorded,
  visibleHeading,
} from './test-reading-translation'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)

const title = '切り替える発表'
const keyboard = 'キーボードで読む発表'
const returning = '元の画面に戻る発表'
const reload = '読み込み直す発表'
const disabled = '翻訳を止めた発表'
const notice = 'Auto-translated from Japanese'
const firstRange = [...firstScreen, 5, 6, 7]
const lastRange = [9, 10, 11, 12, 13, 14]

beforeAll(async () => {
  await seedSlides('switching', title, 14)
  await seedSlides('keyboard', keyboard, 26)
  // Keep the Japanese page headings, but exclude the title from translation.
  await drizzle(db)
    .update(deployments)
    .set({ title: 'Reading with the keyboard' })
    .where(eq(deployments.deck_id, 'keyboard'))
  await seedSlides('returning', returning, 4)
  await seedSlides('reload', reload, 4)
  await seedSlides('disabled', disabled, 4)
})

const button = (page: Page) =>
  page
    .locator('.reading-screen')
    .getByRole('button', { name: 'Automatic translation', exact: true })

async function checkSwitch(page: Page, pressed: boolean) {
  const control = button(page)
  await expect
    .poll(() => control.getAttribute('aria-pressed'))
    .toBe(String(pressed))
  const rect = await control.boundingBox()
  expect(rect?.width).toBeGreaterThanOrEqual(44)
  expect(rect?.height).toBeGreaterThanOrEqual(44)
  await expect
    .poll(() => page.locator('.reading-translation-notice').textContent())
    .toBe(pressed ? notice : '')
}

async function checkPages(
  page: Page,
  numbers: number[],
  heading: (n: number) => string,
) {
  await expect
    .poll(async () => {
      const visible = await page.locator('.reading-page').evaluateAll(
        (boxes, ns) =>
          ns.every((n) => {
            const frame = boxes[n - 1]?.querySelector('iframe.reading-frame')
            return frame && getComputedStyle(frame).opacity === '1'
          }),
        numbers,
      )
      if (!visible) return []
      return Promise.all(numbers.map((n) => visibleHeading(page, n)))
    })
    .toEqual(numbers.map(heading))
}

function translationRequests(page: Page) {
  const texts: string[] = []
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().includes('/api/public/translations/')
    )
      texts.push(...request.postDataJSON().texts)
  })
  return texts
}

// Keep each frame's own baseline, including frames retained outside the viewport.
function watchLayout() {
  const column = document.querySelector<HTMLElement>('.reading-pages')!
  const header = document.querySelector('.reading-header')!
  const baseline = new Map<Element, number[]>()
  let maxDelta = 0
  let paints = 0
  function measure(node: Element, offset: number) {
    const rect = node.getBoundingClientRect()
    const values = [rect.x, rect.y + offset, rect.width, rect.height]
    const first = baseline.get(node)
    if (!first) return baseline.set(node, values)
    values.forEach((value, i) => {
      maxDelta = Math.max(maxDelta, Math.abs(value - first[i]))
    })
  }
  function tick() {
    paints++
    for (const node of header.children) measure(node, 0)
    const button = header.querySelector('.reading-translation-button')
    if (button && !button.hasAttribute('hidden')) measure(button, 0)
    const offset = column.scrollTop - column.getBoundingClientRect().top
    for (const box of column.querySelectorAll(':scope > .reading-page')) {
      measure(box, offset)
      const frame = box.querySelector('iframe.reading-frame')
      if (frame) measure(frame, offset)
    }
    requestAnimationFrame(tick)
  }
  tick()
  return () => ({ maxDelta, paints })
}

// What is left beside fullscreen. The place that waits for the button of the
// translation must not be there, or the end of the header looks empty.
const spaceAtTheEnd = (page: Page) =>
  page.locator('.reading-header').evaluate((header) => {
    const fullscreen = header.querySelector('.reading-switch')!
    return (
      header.getBoundingClientRect().right -
      fullscreen.getBoundingClientRect().right
    )
  })

async function checkWaiting(page: Page) {
  const header = page.locator('.reading-header')
  const slot = header.locator('.reading-translation-slot')
  expect(await button(page).count()).toBe(0)
  expect(await slot.locator('button').getAttribute('hidden')).not.toBeNull()
  expect(await slot.boundingBox()).toMatchObject({ width: 44, height: 44 })
  expect(await header.boundingBox()).toMatchObject({ y: 0, height: 56 })
  expect(await spaceAtTheEnd(page)).toBe(4)
  expect(
    await header.evaluate((el) => Array.from(el.children, (c) => c.className)),
  ).toEqual([
    'reading-back',
    'reading-title',
    'reading-translation-slot',
    'reading-switch',
  ])
  const line = page.locator(
    '.reading-pages > .reading-translation-notice:first-child',
  )
  expect(await line.textContent()).toBe('')
  expect(await line.boundingBox()).toMatchObject({ height: 24 })
}

async function scrollToEnd(page: Page) {
  const column = page.locator('.reading-pages')
  // Retain one untranslated page outside the final request range.
  await column.evaluate((el) => {
    const eighth = el.querySelectorAll('.reading-page')[7]
    el.scrollTop +=
      eighth.getBoundingClientRect().top - el.getBoundingClientRect().top
  })
  await checkPages(page, [8], (n) => original(title, n))
  await column.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await checkPages(page, lastRange, (n) => original(title, n))
  await expect
    .poll(() => page.locator('.reading-page-number').textContent())
    .toBe('14/14')
}

async function resumeAtEnd(page: Page, requests: string[]) {
  await page.evaluate(() => {
    const control = document.querySelector('.reading-translation-button')!
    control.addEventListener(
      'click',
      () => {
        const w = window as unknown as ReadingWindow
        w.samples.length = 0
      },
      { capture: true, once: true },
    )
  })
  await button(page).click()
  await page.clock.runFor(READING_TRANSLATION_STABLE_MS - 1)
  expect(requests).toEqual([])
  await page.clock.runFor(1)
  await page.clock.resume()
  await checkPages(page, lastRange, english)
  await checkSwitch(page, true)
  expect(requests.toSorted()).toEqual(
    lastRange.map((n) => original(title, n)).sort(),
  )
  await page.waitForFunction((ids) => {
    const w = window as unknown as ReadingWindow
    return ids.every((n) => w.samples.some((s) => s.n === n && s.opacity === 1))
  }, lastRange.slice(-4))
  const samples = await recorded(page)
  for (const n of lastRange.slice(-4)) {
    const rows = samples.filter((s) => s.n === n)
    expect(rows.some((s) => s.opacity === 0)).toBe(true)
    const visible = rows.filter((s) => s.opacity > 0)
    expect(visible.some((s) => s.text === english(n))).toBe(true)
    const exposed = visible.filter((s) => s.text === original(title, n))
    expect(exposed).toHaveLength(0)
  }
}

test('F49-AC61 F49-AC62 F49-AC63 F49-AC64 F49-AC66 F49-AC71 F50-AC84 F50-AC87: Given Japanese slides awaiting translation When switching to original and back after scrolling Then the controls and frames stay in place and only nearby pages resume without flashing originals', async () => {
  await withReader(
    'switching',
    async (page, model) => {
      await openReading(page, 14)
      await expect
        .poll(() => model.run.mock.calls.length)
        .toBeGreaterThanOrEqual(firstScreen.length)
      await checkWaiting(page)
      const layout = await page.evaluateHandle(watchLayout)
      model.open()
      await checkPages(page, firstRange, english)
      await checkSwitch(page, true)
      const line = page.locator('.reading-translation-notice')
      expect(await line.isVisible()).toBe(true)
      await page.clock.pauseAt(new Date(60_000))
      // Page one is retained behind the window. Stop before new requests start.
      await page.locator('.reading-pages').evaluate((el) => {
        el.scrollTop = 700
      })
      await checkPages(page, [1], english)
      await page.locator('.reading-page').nth(7).locator('iframe').waitFor({
        state: 'attached',
      })
      await expect
        .poll(() => line.evaluate((el) => el.getBoundingClientRect().bottom))
        .toBeLessThanOrEqual(56)
      expect(await page.locator('.reading-header').boundingBox()).toMatchObject(
        {
          y: 0,
        },
      )
      const requests = translationRequests(page)
      const before = model.run.mock.calls.length
      await button(page).click()
      await checkSwitch(page, false)
      await checkPages(page, firstRange, (n) => original(title, n))
      await scrollToEnd(page)
      await page.clock.runFor(READING_TRANSLATION_STABLE_MS)
      await checkPages(page, [...firstRange, 8, ...lastRange], (n) =>
        original(title, n),
      )
      await checkSwitch(page, false)
      expect(requests).toEqual([])
      expect(model.run).toHaveBeenCalledTimes(before)
      await resumeAtEnd(page, requests)
      const result = await layout.evaluate((read) => read())
      expect(result.paints).toBeGreaterThan(1)
      expect(result.maxDelta).toBe(0)
    },
    true,
  )
}, 40_000)

test('F49-AC62 F49-AC64: Given a focused translation button When switching by keyboard Then focus and the selected state persist while the translation is pending', async () => {
  await withReader('keyboard', async (page, model, posts) => {
    model.open()
    await openReading(page, 26)
    await checkPages(page, firstRange, english)
    const control = page.locator('.reading-translation-button')
    const line = page.locator('.reading-translation-notice')
    await control.focus()
    await page.keyboard.press('Enter')
    expect(await control.getAttribute('hidden')).toBeNull()
    expect(await control.getAttribute('aria-pressed')).toBe('false')
    await expectLocator(control).toBeFocused()
    expect(await line.textContent()).toBe('')

    // A retained frame can apply a cached translation without another POST.
    await posts.waitForIdle()
    const requested = new Set(
      posts.requests.flatMap((request) => request.postDataJSON().texts),
    )
    const cachedPages = Array.from({ length: 26 }, (_, i) => i + 1).filter(
      (n) => requested.has(original(keyboard, n)),
    )
    expect(cachedPages).toEqual(expect.arrayContaining(firstRange))
    for (const n of [10, 17, 23]) {
      await page.locator('.reading-pages').evaluate((column, n) => {
        const box = column.querySelectorAll('.reading-page')[n - 1]
        column.scrollTop +=
          box.getBoundingClientRect().top - column.getBoundingClientRect().top
      }, n)
      await checkPages(page, [n], (i) => original(keyboard, i))
    }
    // The target frame may already exist before the scroll updates the window.
    await expect
      .poll(() =>
        page
          .locator('.reading-page')
          .evaluateAll(
            (boxes, pages) =>
              pages.filter((n) =>
                boxes[n - 1].querySelector('iframe.reading-frame'),
              ),
            cachedPages,
          ),
      )
      .toEqual([])
    const gate = Promise.withResolvers<void>()
    const endpoint = '**/api/public/translations/owner/keyboard'
    let pending = false
    await page.route(endpoint, async (route) => {
      if (route.request().postDataJSON().texts.includes(original(keyboard, 23)))
        pending = true
      await gate.promise
      await route.fallback()
    })
    try {
      await expectLocator(control).toBeFocused()
      await page.keyboard.press('Enter')
      expect(await control.getAttribute('hidden')).toBeNull()
      expect(await control.getAttribute('aria-pressed')).toBe('true')
      await expectLocator(control).toBeFocused()
      await expect.poll(() => pending).toBe(true)
      await expectLocator(control).toBeFocused()
      expect(await line.textContent()).toBe('')
    } finally {
      gate.resolve()
    }
    await checkPages(page, [23], english)
  })
})

async function backToViewer(page: Page) {
  await page.locator('.reading-back').click()
  await page.locator('.reading-screen').waitFor({ state: 'hidden' })
}

test('F50-AC84 F50-AC282 F50-AC87 F50-AC88 F49-AC64: Given original was selected in reading When returning to the viewer before and after reselecting auto Then the main page follows the choice and its translation mark stays visible and follows the choice', async () => {
  await withReader('returning', async (page, model) => {
    model.open()
    const heading = page.frameLocator('iframe#deck').locator('svg.current h1')
    await expect.poll(() => heading.textContent()).toBe(english(1))
    await expectMark(page, 'on')
    await openReading(page, 4)
    await checkPages(page, firstScreen, english)
    await checkSwitch(page, true)
    const requests = translationRequests(page)
    const before = model.run.mock.calls.length
    await button(page).click()
    await checkPages(page, firstScreen, (n) => original(returning, n))
    await backToViewer(page)
    await expect.poll(() => heading.textContent()).toBe(original(returning, 1))
    await expectMark(page, 'off')
    await page.locator('.viewer-vertical-trigger').click()
    await checkPages(page, firstScreen, (n) => original(returning, n))
    await checkSwitch(page, false)
    expect(requests).toEqual([])
    expect(model.run).toHaveBeenCalledTimes(before)
    await button(page).click()
    await checkPages(page, firstScreen, english)
    await checkSwitch(page, true)
    await backToViewer(page)
    await expect.poll(() => heading.textContent()).toBe(english(1))
    await expectMark(page, 'on')
  })
})

test('F50-AC84 F50-AC89: Given original was selected with a translation pending When the answer arrives Then the page stays original until reloading the shared URL restores automatic translation', async () => {
  await withReader('reload', async (page, model) => {
    model.open()
    const gate = Promise.withResolvers<void>()
    const endpoint = '**/api/public/translations/**'
    const fourth = original(reload, 4)
    await page.route(endpoint, async (route) => {
      if (route.request().postDataJSON().texts.includes(fourth))
        await gate.promise
      await route.fallback()
    })
    const pending = page.waitForRequest(
      (request) =>
        request.url().includes('/api/public/translations/') &&
        request.postDataJSON().texts.includes(fourth),
    )
    await openReading(page, 4)
    const request = await pending
    try {
      await checkPages(page, [1, 2, 3], english)
      await button(page).click()
      await checkSwitch(page, false)
    } finally {
      gate.resolve()
    }
    const response = await request.response()
    expect(await response?.json()).toMatchObject({ texts: [english(4)] })
    await checkPages(page, firstScreen, (n) => original(reload, n))
    await backToViewer(page)
    const heading = page.frameLocator('iframe#deck').locator('svg.current h1')
    await expect.poll(() => heading.textContent()).toBe(original(reload, 1))
    await page.reload()
    await pageReady(page)
    await stylesApplied(page)
    await expect.poll(() => heading.textContent()).toBe(english(1))
    await expectMark(page, 'on')
  })
})

test('F49-AC65 F49-AC71: Given the author disabled translation When vertical reading opens Then fullscreen is at the same place, and there is no switch, reserved space, notice or translation request', async () => {
  await setTranslationAllowed(db, OWNER_ID, false, 1)
  try {
    await withReader(
      'disabled',
      async (page, model) => {
        await page.clock.pauseAt(new Date(60_000))
        const requests = translationRequests(page)
        await openReading(page, 4)
        await checkPages(page, firstScreen, (n) => original(disabled, n))
        await page.clock.runFor(READING_TRANSLATION_STABLE_MS)
        expect(await button(page).count()).toBe(0)
        for (const selector of [
          '.reading-translation-slot',
          '.reading-translation-button',
          '.reading-translation-notice',
        ])
          expect(await page.locator(selector).count()).toBe(0)
        expect(await spaceAtTheEnd(page)).toBe(4)
        expect(requests).toEqual([])
        expect(model.run).not.toHaveBeenCalled()
      },
      true,
    )
  } finally {
    await setTranslationAllowed(db, OWNER_ID, true, 1)
  }
})
