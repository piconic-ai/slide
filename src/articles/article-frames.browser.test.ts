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
    body: [
      '[Before](' + viewer + ')',
      viewer + '/3',
      '[After](' + viewer + ')',
      'More text.\n\n'.repeat(40),
    ].join('\n\n'),
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

test('F50-AC205, F50-AC208, F50-AC210: Given page three, When scrolling over the frame and activating its link, Then only activation moves the main slides and Tab skips the frame', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage({
      locale: 'en',
      reducedMotion: 'reduce',
    })
    await page.route('**/*', (route) => serve(route, env))
    await page.goto(viewer + '?lang=en')
    await stylesApplied(page)
    const box = page.locator('[data-article-frame]')
    const link = box.getByRole('link', { name: 'Move the slides to page 3' })
    const main = page.frameLocator('#deck')
    await main.getByText('Page 1', { exact: true }).waitFor()
    const frame = box.locator('iframe')
    expect(await frame.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin',
    )
    expect(await frame.getAttribute('title')).toBe(
      await link.getAttribute('aria-label'),
    )
    const visible = box.frameLocator('iframe').locator('section:visible')
    await expect.poll(() => visible.allTextContents()).toEqual(['Page 3'])
    await box.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await box.hover()
    const scroll = () => page.evaluate(() => window.scrollY)
    const before = await scroll()
    await page.mouse.wheel(0, 100)
    await expect.poll(scroll).toBeGreaterThan(before)
    expect(await main.getByText('Page 1', { exact: true }).isVisible()).toBe(
      true,
    )
    await box.click()
    await main.getByText('Page 3', { exact: true }).waitFor()
    await expect.poll(scroll).toBeLessThan(before)
    await expect.poll(() => new URL(page.url()).pathname).toBe('/@owner/talk/3')

    const article = page.locator('[data-viewer-article]')
    await article.getByRole('link', { name: 'Before' }).focus()
    await page.keyboard.press('Tab')
    expect(await link.evaluate((el) => el.matches(':focus-visible'))).toBe(true)
    expect(
      await link.evaluate((el) => getComputedStyle(el).outlineStyle),
    ).not.toBe('none')
    await page.keyboard.press('Tab')
    const after = article.getByRole('link', { name: 'After' })
    expect(await after.evaluate((el) => el.matches(':focus'))).toBe(true)
  } finally {
    await browser.close()
  }
}, 30_000)
