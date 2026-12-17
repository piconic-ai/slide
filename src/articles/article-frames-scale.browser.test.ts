import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { handwritten, serve, store } from '../share/test-page-nav-browser'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
Object.assign(env, { CONTENT_ORIGIN: 'https://content.example' })
const viewer = TEST_ORIGIN + '/@owner/talk'

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  const id = await seedPublic(env.DB, 'talk', 1, 'Talk')
  await store(env, id, 'index.html', Buffer.from(handwritten))
  await keepArticle(env.DB, {
    deckId: 'talk',
    body: viewer + '/3',
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

test('F26-AC122: Given an embedded page, When the viewport narrows, Then the 1280px slide still fits its box', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage({ locale: 'en' })
    await page.route('**/*', (route) => serve(route, env))
    await page.goto(viewer + '?lang=en')
    await stylesApplied(page)
    const box = page.locator('[data-article-frame]')
    await box
      .frameLocator('iframe')
      .getByText('Page 3', { exact: true })
      .waitFor()
    const src = await box.locator('iframe').getAttribute('src')
    const frame = page.frames().find((item) => item.url() === src)
    if (!frame) throw new Error('Missing article frame')
    const measure = () =>
      box.locator('iframe').evaluate((el) => {
        const slide = el.getBoundingClientRect()
        const bounds = el.parentElement!.getBoundingClientRect()
        return {
          width: bounds.width,
          error: Math.max(
            Math.abs(slide.width - bounds.width),
            Math.abs(slide.height - bounds.height),
          ),
        }
      })
    // Allow one CSS pixel for rounding of the scaled 16:9 rectangle.
    const checkFit = async () => {
      await expect
        .poll(async () => (await measure()).error)
        .toBeLessThanOrEqual(1)
      expect(await frame.evaluate(() => window.innerWidth)).toBe(1280)
    }
    await checkFit()
    const initial = await measure()
    await page.setViewportSize({ width: 320, height: 640 })
    await expect
      .poll(async () => (await measure()).width)
      .toBeLessThan(initial.width)
    await checkFit()
  } finally {
    await browser.close()
  }
}, 30_000)
