import { drizzle } from 'drizzle-orm/d1'
import { chromium, firefox, webkit, type Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { pageKeyOf } from '../translations/page-key'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { savePageTranslation } from '../translations/store'
import {
  english,
  firstScreen,
  frames,
  openReading,
  original,
  readingTranslationTests,
  type ReadingWindow,
  recorded,
  visibleHeading,
  waitTranslated,
} from './reading-translation-test-support'
import { READING_TRANSLATION_POSITION_EVENT } from './viewer-translation-events'

const engineName = process.env.BROWSER ?? 'chromium'
const engine = { chromium, webkit, firefox }[engineName]
if (!engine) throw new Error(`Unknown BROWSER: ${engineName}`)
const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  engine,
)

const longTitle = '長い発表'
beforeAll(async () => {
  await seedSlides('held', '最初の発表', 8)
  await seedSlides('late', '遅い発表', 8)
  await seedSlides('unwatched', '監視のない発表', 8)
  await seedSlides('long', longTitle, 30)
})

const firstRange = [...firstScreen, 5, 6, 7]
const lastRange = [25, 26, 27, 28, 29, 30]

function counts(samples: Awaited<ReturnType<typeof recorded>>) {
  const visible = samples.filter((s) => s.opacity > 0)
  return {
    original: visible.filter((s) => s.text && s.text !== english(s.n)).length,
    blank: samples.filter((s) => !s.opacity || !s.text).length,
    black: samples.filter(
      (s) =>
        !s.opacity &&
        ['rgb(0, 0, 0)', 'rgba(0, 0, 0, 0)'].includes(s.background),
    ).length,
  }
}

test('F50-AC73 F50-AC77 F50-AC78: Given white Japanese slides and an English reader, When vertical reading opens and translations arrive, Then the visible frames stay in place without showing originals or black backgrounds', async () => {
  await withReader('held', async (page, model) => {
    await openReading(page, 8)
    await expect
      .poll(() => model.run.mock.calls.length)
      .toBeGreaterThanOrEqual(firstScreen.length)
    const headings = () =>
      Promise.all(firstScreen.map((n) => visibleHeading(page, n)))
    expect(await headings()).toEqual(
      firstScreen.map((n) => original('最初の発表', n)),
    )
    await page.waitForFunction((ns) => {
      const { changes } = window as unknown as ReadingWindow
      return ns.every((n) => changes[n]?.at(-1)?.text)
    }, firstScreen)
    const waiting = await recorded(page)
    for (const n of firstScreen) {
      const held = waiting.filter((s) => s.n === n && s.opacity === 0)
      expect(held.length).toBeGreaterThan(0)
      expect(held.some((s) => s.text === original('最初の発表', n))).toBe(true)
    }
    model.open()
    await waitTranslated(page, firstScreen)
    expect(await headings()).toEqual(firstScreen.map(english))
    await page.waitForFunction(() => {
      const { samples } = window as unknown as ReadingWindow
      return samples.slice(-4).filter((s) => s.opacity === 1).length === 4
    })
    const samples = await recorded(page)
    console.log(
      'F50-AC77 F50-AC78',
      JSON.stringify({ samples: samples.length, ...counts(samples) }),
    )
    for (const n of firstScreen) {
      const rows = samples.filter((s) => s.n === n)
      expect(rows.some((s) => s.opacity === 1 && s.text === english(n))).toBe(
        true,
      )
      expect(counts(rows)).toMatchObject({ original: 0, black: 0 })
      // Ignore the initial scale adjustment, but require a stable baseline before translation.
      const settled = rows.findIndex(
        (row, i) =>
          i > 0 &&
          row.height === rows[i - 1].height &&
          row.opacity === 0 &&
          rows[i - 1].opacity === 0,
      )
      expect(settled).toBeGreaterThan(0)
      expect(
        new Set(rows.slice(settled).map((s) => [s.x, s.y, s.height].join(',')))
          .size,
      ).toBe(1)
    }
  })
})

test('F50-AC79 F50-AC80: Given a delayed translation, When four seconds elapse and the answer arrives later, Then the original becomes readable and the frame never hides again', async () => {
  await withReader('late', async (page, model) => {
    await page.clock.pauseAt(new Date(60_000))
    await openReading(page, 8)
    const first = frames(page).first()
    await expect
      .poll(() => first.getAttribute('data-reading-hold-started'))
      .toBe('')
    const opacity = () => first.evaluate((el) => getComputedStyle(el).opacity)
    await page.clock.fastForward(3999)
    expect(await opacity()).toBe('0')
    expect(await first.getAttribute('data-translation-hold')).toBe('')
    await page.clock.runFor(1)
    expect(await opacity()).toBe('1')
    expect(await first.getAttribute('data-translation-hold')).toBeNull()
    expect(await visibleHeading(page, 1)).toBe(original('遅い発表', 1))
    await page.clock.resume()
    await page.waitForFunction(() => {
      const { samples } = window as unknown as ReadingWindow
      return samples.some((s) => s.n === 1 && s.opacity === 1)
    })
    await expect.poll(() => model.run.mock.calls.length).toBeGreaterThan(0)
    model.open()
    await expect.poll(() => visibleHeading(page, 1)).toBe(english(1))
    await waitTranslated(page, [1])
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    )
    const rows = (await recorded(page)).filter((s) => s.n === 1)
    const shown = rows.findIndex((s) => s.opacity === 1)
    expect(shown).toBeGreaterThan(0)
    const hiddenAgain = rows.slice(shown).filter((s) => s.opacity !== 1).length
    console.log(
      'F50-AC79 F50-AC80',
      JSON.stringify({ samples: rows.length, hiddenAgain }),
    )
    expect(hiddenAgain).toBe(0)
    expect(await opacity()).toBe('1')
  })
})

test('F50-AC79: Given no position events reach the translation watcher, When a reading frame loads, Then CSS reveals its original after four seconds without JavaScript releasing the hold', async () => {
  await withReader('unwatched', async (page, model) => {
    model.open()
    await page.evaluate((name) => {
      document.addEventListener(
        name,
        (event) => event.stopImmediatePropagation(),
        true,
      )
    }, READING_TRANSLATION_POSITION_EVENT)
    await openReading(page, 8)
    const first = frames(page).first()
    await expect
      .poll(() => first.getAttribute('data-reading-hold-started'))
      .toBe('')
    const before = await first.evaluate((frame) => {
      const opacity = getComputedStyle(frame).opacity
      const animation = frame
        .getAnimations()
        .find(
          (item) =>
            item instanceof CSSAnimation &&
            item.animationName === 'translation-hold-release',
        )
      if (!animation) throw new Error('Missing reading hold animation')
      const timing = animation.effect?.getTiming()
      animation.finish()
      return { opacity, delay: timing?.delay, duration: timing?.duration }
    })
    expect(before).toEqual({ opacity: '0', delay: 4000, duration: 0 })
    expect(
      await first.evaluate((frame) => getComputedStyle(frame).opacity),
    ).toBe('1')
    expect(await first.getAttribute('data-translation-hold')).toBe('')
    expect(await visibleHeading(page, 1)).toBe(original('監視のない発表', 1))
  })
})

async function scrollThrough(page: Page, speed: number) {
  return page.locator('.reading-pages').evaluate((column, speed) => {
    const boxes = column.querySelectorAll('.reading-page')
    const stride =
      boxes[1].getBoundingClientRect().top -
      boxes[0].getBoundingClientRect().top
    const end = column.scrollHeight - column.clientHeight
    return new Promise<{ stride: number; pagesPerSecond: number }>(
      (resolve) => {
        let start: number | undefined
        function step(now: number) {
          start ??= now
          const elapsed = (now - start) / 1000
          const distance = elapsed * stride * speed
          column.scrollTop = Math.min(distance, end)
          if (distance < end) requestAnimationFrame(step)
          else
            requestAnimationFrame(() =>
              resolve({ stride, pagesPerSecond: end / stride / elapsed }),
            )
        }
        requestAnimationFrame(step)
      },
    )
  }, speed)
}

test('F50-AC83: Given 30 pages, When the reader scrolls to the end at ten pages per second, Then vertical reading makes at most 13 translation requests including both stops', async () => {
  await withReader('long', async (page) => {
    let requests = 0
    await page.route('**/api/public/translations/**', async (route) => {
      const request = route.request()
      if (
        request.method() === 'POST' &&
        (await page.evaluate(() =>
          document.documentElement.classList.contains('reading-open'),
        ))
      )
        requests++
      await route.fallback()
    })
    await openReading(page, 30)
    await waitTranslated(page, firstRange)
    const motion = await scrollThrough(page, 10)
    await waitTranslated(page, lastRange)
    console.log('F50-AC83', JSON.stringify({ ...motion, requests }))
    expect(motion.pagesPerSecond).toBeCloseTo(10, 0)
    expect(requests).toBeGreaterThan(0)
    expect(requests).toBeLessThanOrEqual(13)
  })
}, 40_000)

test('F50-AC82: Given 30 saved translations, When the reader scrolls at one page per second, Then every page enters the screen translated without a blank or original frame', async () => {
  for (let n = 1; n <= 30; n++) {
    const key = await pageKeyOf({
      sentences: [original(longTitle, n)],
      target: 'en',
      version: TRANSLATION_VERSION,
    })
    await savePageTranslation(db, {
      key,
      translation: { kind: 'translated', texts: [english(n)] },
      now: 1,
    })
  }
  await withReader('long', async (page, model) => {
    await openReading(page, 30)
    await waitTranslated(page, firstScreen)
    const motion = await scrollThrough(page, 1)
    await waitTranslated(page, lastRange)
    const entering = (await recorded(page)).filter((s) => s.n > 4)
    const stats = counts(entering)
    console.log(
      'F50-AC82',
      JSON.stringify({ ...motion, frames: entering.length, ...stats }),
    )
    expect(motion.pagesPerSecond).toBeCloseTo(1, 1)
    expect(new Set(entering.map((s) => s.n)).size).toBe(26)
    expect(stats).toMatchObject({ original: 0, blank: 0 })
    expect(model.run).not.toHaveBeenCalled()
  })
}, 60_000)
