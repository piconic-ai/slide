import type { Locator, Page } from 'playwright'
import { expect, test } from 'vitest'
import { smallCoverPath } from '../covers/small-cover-path'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { serve } from './test-page-nav-browser'

async function jpeg(page: Page, color: string) {
  const data = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    context.fillStyle = fill
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg')
  }, color)
  return Buffer.from(data.split(',')[1], 'base64')
}

function monitor(original: Locator) {
  return original.evaluateHandle(async (image: HTMLImageElement) => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const src = image.src
    const cover = image.parentElement!
    const neighbors = document.querySelectorAll(
      '.home-slides .timeline-card-body, .home-slides .slide-by',
    )
    const bounds = (node: Element) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return [x + scrollX, y + scrollY, width, height]
    }
    const layout = () =>
      JSON.stringify([image, cover, ...neighbors].map(bounds))
    const initial = layout()
    let stable = true
    let frame: number
    function sample() {
      if (
        !image.isConnected ||
        image.src !== src ||
        !image.hasAttribute('data-cover') ||
        !image.naturalWidth ||
        !image.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }) ||
        layout() !== initial
      )
        stable = false
      frame = requestAnimationFrame(sample)
    }
    sample()
    return () => {
      cancelAnimationFrame(frame)
      return stable
    }
  })
}

test('F50-AC252 F50-AC253 F50-AC254 F50-AC237: Given a visible original, When English arrives and Show original is clicked, Then the cover stays in place and Japanese makes no English requests', async () => {
  const platform = await getPlatformProxy<Env>({ persist: false })
  const env = testEnv(platform.env)
  Object.assign(env, {
    CONTENT_ORIGIN: 'https://content.example',
    TRANSLATED_COVER_SHOTS: 'on',
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
  })
  const browser = await openTestBrowser()
  const gate = Promise.withResolvers<void>()
  try {
    await applyMigrations(env.DB)
    await signIn(env)
    const small = (id: string) =>
      smallCoverPath({ kind: 'deployment', id }, 480)
    const path = small(await seedPublic(env.DB, 'sky', 2, '青い空'))
    const failed = small(await seedPublic(env.DB, 'sea', 1, '青い海'))
    const page = await browser.newPage({
      viewport: { width: 1280, height: 1100 },
    })
    const blue = await jpeg(page, 'blue')
    const red = await jpeg(page, 'red')
    const requests: string[] = []
    const japanese: string[] = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()).pathname
      if (url === failed) return route.abort()
      if (url === path)
        return route.fulfill({ contentType: 'image/jpeg', body: blue })
      if (url.startsWith('/covers/small/480/ja/')) {
        japanese.push(url)
        return route.fulfill({ status: 204 })
      }
      if (url.startsWith('/covers/small/480/en/')) {
        requests.push(url)
        await gate.promise
        return route.fulfill({ contentType: 'image/jpeg', body: red })
      }
      if (url === '/api/public/translations/titles')
        return route.fulfill({
          json: { results: [{ translated: true, texts: ['Blue sea'] }] },
        })
      return serve(route, env)
    })
    const original = page.locator(
      `.deck-cover[data-loaded] > img[data-cover][src="${path}"]`,
    )
    await page.goto(TEST_ORIGIN + '/?lang=ja')
    await original.waitFor()
    const ja = path.replace('/480/', '/480/ja/')
    await expect.poll(() => japanese.length).toBeGreaterThanOrEqual(1)
    expect(japanese.length).toBeLessThanOrEqual(2)
    expect(new Set(japanese)).toEqual(new Set([ja]))
    expect(requests).toEqual([])

    await page.goto(TEST_ORIGIN + '/?lang=en')
    await stylesApplied(page)
    const restore = page.getByRole('button', { name: 'Show original' })
    await restore.waitFor()
    const english = path.replace('/480/', '/480/en/')
    // The initial fetch and the Image load can request the same URL twice.
    await expect.poll(() => requests.length).toBeGreaterThanOrEqual(1)
    expect(requests.length).toBeLessThanOrEqual(2)
    expect(new Set(requests)).toEqual(new Set([english]))
    const layer = page.locator(`img[data-cover] + img[src="${english}"]`)
    const watch = await monitor(original)
    const before = await original.screenshot()
    expect(await layer.count()).toBe(0)
    gate.resolve()
    await layer.waitFor()
    // Both images fill the same containing block, with no rounding gap.
    expect(await layer.boundingBox()).toEqual(await original.boundingBox())
    expect(await original.screenshot()).not.toEqual(before)
    await restore.click()
    await layer.waitFor({ state: 'detached' })
    expect(await original.screenshot()).toEqual(before)
    expect(await watch.evaluate((stop) => stop())).toBe(true)
  } finally {
    gate.resolve()
    await browser.close()
    await platform.dispose()
  }
})
