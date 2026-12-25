import type { Page } from 'playwright'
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

test('F50-AC237 F50-AC252 F50-AC253 F50-AC254: Given a Japanese home with an English slide, When its cover decodes, Then one Japanese layer covers the original in place until Show original', async () => {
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
    const path = small(await seedPublic(env.DB, 'sky', 2, 'Blue sky'))
    const failed = small(await seedPublic(env.DB, 'sea', 1, 'Blue sea'))
    const viewport = { width: 1280, height: 1100 }
    const page = await browser.newPage({ viewport })
    const blue = await jpeg(page, 'blue')
    const red = await jpeg(page, 'red')
    const translated = path.replace('/480/', '/480/ja/')
    const requests: string[] = []
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()).pathname
      if (url === failed) return route.abort()
      if (url === path)
        return route.fulfill({ contentType: 'image/jpeg', body: blue })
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
    const restore = page.getByRole('button', { name: '原文を表示' })
    await restore.waitFor()
    await original.waitFor()
    await expect.poll(() => requests.length).toBeGreaterThanOrEqual(1)
    expect(requests.length).toBeLessThanOrEqual(2)
    expect(new Set(requests)).toEqual(new Set([translated]))
    expect(await layer.count()).toBe(0)
    const before = await original.screenshot()
    const bounds = await original.boundingBox()
    gate.resolve()
    await layer.waitFor()
    expect(await layer.count()).toBe(1)
    expect(await layer.getAttribute('src')).toBe(translated)
    expect(await layer.boundingBox()).toEqual(bounds)
    expect(await original.screenshot()).not.toEqual(before)
    expect(new Set(requests)).toEqual(new Set([translated]))
    await restore.click()
    await layer.waitFor({ state: 'detached' })
    expect(await original.boundingBox()).toEqual(bounds)
    expect(await original.screenshot()).toEqual(before)
  } finally {
    gate.resolve()
    await browser.close()
    await platform.dispose()
  }
})
