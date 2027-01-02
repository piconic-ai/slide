import type { Locator, Page } from 'playwright'
import { expect, test } from 'vitest'
import { smallCoverPath } from '../covers/small-cover-path'
import { seedTalkLink } from '../communities/test-communities'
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

test('F50-AC253 F50-AC295 F50-AC300 F50-AC302 F50-AC303: Given covers on a poster and in the list of new slides, with titles in Japanese, When English arrives and the switch that comes with it is pressed, Then each cover stays in place, and the Japanese page asks for none of them', async () => {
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
    await seedPublic(env.DB, 'sea', 1, '青い海')
    const gathered = small(await seedPublic(env.DB, 'hill', 3, '青い丘'))
    const latin = small(await seedPublic(env.DB, 'lake', 3, 'Lake'))
    await seedPublic(env.DB, 'moon', 3, 'Moon')
    // It takes three to make a poster.
    for (const deckId of ['hill', 'lake', 'moon'])
      await seedTalkLink(env.DB, {
        deckId,
        url: 'https://meetup.connpass.com/event/1/',
        title: 'Meetup #1',
      })
    const page = await browser.newPage({
      viewport: { width: 1280, height: 1100 },
    })
    const blue = await jpeg(page, 'blue')
    const red = await jpeg(page, 'red')
    const requests: string[] = []
    const japanese: string[] = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()).pathname
      const isJapanese = page.url().endsWith('ja')
      if (url === path || url === gathered || (url === latin && isJapanese))
        return route.fulfill({ contentType: 'image/jpeg', body: blue })
      // The other slides have no cover, so theirs is asked for in no language.
      if (/^\/covers\/small\/\d+\/[^/]+$/.test(url)) return route.abort()
      if (/^\/covers\/small\/\d+\/ja\//.test(url)) {
        japanese.push(url)
        return route.fulfill({ status: 204 })
      }
      if (/^\/covers\/small\/\d+\/en\//.test(url)) {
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
    // The one with a title in Latin letters may be in English, so it is asked for.
    await expect
      .poll(() => japanese)
      .toEqual([latin.replace('/480/', '/480/ja/')])
    expect(requests).toEqual([])

    await page.goto(TEST_ORIGIN + '/?lang=en')
    await stylesApplied(page)
    const english = path.replace('/480/', '/480/en/')
    const gatheredEnglish = gathered.replace('/480/', '/480/en/')
    // The initial fetch and the Image load can request the same URL twice.
    await expect
      .poll(() => new Set(requests))
      .toEqual(new Set([english, gatheredEnglish]))
    const layer = page.locator(`img[data-cover] + img[src="${english}"]`)
    const poster = page.locator(`.poster img[data-cover][src="${gathered}"]`)
    const overPoster = page.locator(
      `.poster img[data-cover] + img[src="${gatheredEnglish}"]`,
    )
    const watch = await monitor(original)
    const place = await poster.boundingBox()
    // Without the face on its corner: its round edge is drawn anew as the page scrolls.
    await original.evaluate((cover) =>
      cover
        .closest('a')
        ?.querySelector<HTMLElement>('.cover-author')
        ?.style.setProperty('visibility', 'hidden'),
    )
    const before = await original.screenshot()
    expect(await layer.count()).toBe(0)
    expect(await overPoster.count()).toBe(0)
    const turn = page.getByRole('button', { name: 'Automatic translation' })
    gate.resolve()
    await layer.waitFor()
    await overPoster.waitFor()
    // Both images fill the same containing block, with no rounding gap.
    expect(await layer.boundingBox()).toEqual(await original.boundingBox())
    expect(await overPoster.boundingBox()).toEqual(place)
    expect(await poster.boundingBox()).toEqual(place)
    expect(await original.screenshot()).not.toEqual(before)
    await turn.click()
    await layer.waitFor({ state: 'detached' })
    await overPoster.waitFor({ state: 'detached' })
    expect(await original.screenshot()).toEqual(before)
    expect(await watch.evaluate((stop) => stop())).toBe(true)
    expect(japanese).toHaveLength(1)
    // Pressed again, it stays under the finger while nothing is translated yet.
    await turn.click()
    expect(
      await turn.evaluate(
        (button) =>
          button === document.activeElement && button.checkVisibility(),
      ),
    ).toBe(true)
    await layer.waitFor()
  } finally {
    gate.resolve()
    await browser.close()
    await platform.dispose()
  }
})
