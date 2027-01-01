import type { Page } from 'playwright'
import { expect, test } from 'vitest'
import { smallCoverPath } from '../covers/small-cover-path'
import { keepCover } from '../covers/test-kept-cover'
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

test('F50-AC253 F50-AC295 F50-AC300 F50-AC302 F50-AC303: Given a Japanese home with English slides, some of whose covers are kept in Japanese, one of them for nothing, When it opens, Then a kept cover is Japanese from the start, another gets a Japanese layer in place, and the switch takes both away, also from slides that come later, and brings them back, for this page alone', async () => {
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
    const path = small(await seedPublic(env.DB, 'sky', 4, 'Blue sky'))
    // Neither has a cover.
    const failed = [
      small(await seedPublic(env.DB, 'sea', 3, 'Blue sea')),
      small(await seedPublic(env.DB, 'sand', 3, 'Blue sand')),
    ]
    const keptInJapanese = async (deckId: string, at: number) => {
      const id = await seedPublic(env.DB, deckId, at, `Blue ${deckId}`)
      await keepCover(env, deckId, id, 'ja')
      return small(id)
    }
    const lake = await keptInJapanese('lake', 3)
    const lost = await keptInJapanese('lost', 3)
    // The sixth, which the page does not begin with.
    const later = await keptInJapanese('hill', 1)
    const viewport = { width: 1280, height: 1100 }
    const page = await browser.newPage({ viewport })
    const blue = await jpeg(page, 'blue')
    const red = await jpeg(page, 'red')
    const inJapanese = (own: string) => own.replace('/480/', '/480/ja/')
    const translated = inJapanese(path)
    const requests: string[] = []
    const originals: string[] = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()).pathname
      if (failed.includes(url)) return route.abort()
      if (url === inJapanese(lost)) return route.fulfill({ status: 404 })
      if (url === inJapanese(lake))
        return route.fulfill({ contentType: 'image/jpeg', body: red })
      if ([path, lake, lost, later].includes(url)) {
        originals.push(url)
        return route.fulfill({ contentType: 'image/jpeg', body: blue })
      }
      if (/^\/covers\/small\/480\/(ja|en)\//.test(url)) {
        requests.push(url)
        await gate.promise
        return route.fulfill({ contentType: 'image/jpeg', body: red })
      }
      if (url === '/api/public/translations/titles')
        return route.fulfill({
          json: { results: [{ translated: true, texts: ['青い海'] }] },
        })
      return serve(route, env)
    })
    await page.goto(TEST_ORIGIN + '/?lang=ja')
    await stylesApplied(page)
    const original = page.locator(
      `.deck-cover[data-loaded] > img[data-cover][src="${path}"]`,
    )
    const layer = page.locator(`img[data-cover] + img[src="${translated}"]`)
    const turn = page.getByRole('button', { name: '自動翻訳' })
    await turn.waitFor()
    await original.waitFor()
    await expect.poll(() => requests.length).toBeGreaterThanOrEqual(1)
    expect(requests.length).toBeLessThanOrEqual(2)
    expect(new Set(requests)).toEqual(new Set([translated]))
    expect(await layer.count()).toBe(0)
    /** The slides whose cover is there to be seen, by the path of the picture. */
    const seen = () =>
      page
        .locator('.deck-cover[data-loaded] > img[data-cover]')
        .evaluateAll((covers: HTMLImageElement[]) =>
          covers
            .filter((cover) => cover.naturalWidth && cover.checkVisibility())
            .map((cover) => new URL(cover.currentSrc).pathname)
            .sort(),
        )
    await expect.poll(seen).toEqual([path, inJapanese(lake), lost].sort())
    expect(originals).not.toContain(lake)
    // Without the face on its corner: its round edge is drawn anew as the page scrolls.
    await original.evaluate((cover) =>
      cover
        .closest('a')
        ?.querySelector<HTMLElement>('.cover-author')
        ?.style.setProperty('visibility', 'hidden'),
    )
    const before = await original.screenshot()
    const bounds = await original.boundingBox()
    gate.resolve()
    await layer.waitFor()
    expect(await layer.count()).toBe(1)
    expect(await layer.getAttribute('src')).toBe(translated)
    expect(await layer.boundingBox()).toEqual(bounds)
    expect(await original.screenshot()).not.toEqual(before)
    expect(new Set(requests)).toEqual(new Set([translated]))
    await turn.click()
    expect(await turn.getAttribute('aria-pressed')).toBe('false')
    await layer.waitFor({ state: 'detached' })
    await expect.poll(seen).toEqual([path, lake, lost].sort())
    await page.getByRole('button', { name: 'もっと見る' }).click()
    await expect.poll(seen).toEqual([path, lake, lost, later].sort())
    expect(requests).not.toContain(inJapanese(later))
    expect(await original.boundingBox()).toEqual(bounds)
    expect(await original.screenshot()).toEqual(before)

    await turn.click()
    await layer.waitFor()
    await expect
      .poll(seen)
      .toEqual([path, inJapanese(lake), lost, inJapanese(later)].sort())

    await turn.click()
    const go = async (path: string) => {
      await page.evaluate((href) => {
        const link = Object.assign(document.createElement('a'), { href })
        document.querySelector('main')!.appendChild(link)
        link.click()
      }, path)
      await page.waitForURL('**' + path)
    }
    await go('/@owner')
    await expect.poll(seen).toContain(inJapanese(lake))
    expect(await turn.getAttribute('aria-pressed')).toBe('true')
    // Nothing is to be turned back here, and what stands beside the switch stays.
    const upload = page.locator('.site-header .to-upload')
    const beside = await upload.boundingBox()
    await go('/@owner/followers')
    await turn.waitFor({ state: 'detached' })
    expect(await upload.boundingBox()).toEqual(beside)
  } finally {
    gate.resolve()
    await browser.close()
    await platform.dispose()
  }
})
