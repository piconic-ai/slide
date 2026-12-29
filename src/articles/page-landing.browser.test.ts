import type { Browser, Page } from 'playwright'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { drawnCovers } from '../covers/test-drawn-covers'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { openPage } from '../drops/test-browser'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { pageReady, stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { keepArticle } from './store'

// The pages are from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  BROWSER: await drawnCovers(platform.env.IMAGES),
} as unknown as Env
const POLL = { timeout: 10_000 }
/** Slides that show the number of the page they are on. */
const SLIDES = `<!doctype html><title>Talk</title><h1></h1><script>
  const show = () => (document.querySelector('h1').textContent = 'Page ' + (location.hash.slice(1) || 1))
  addEventListener('hashchange', show); show()</script>`

let browser: Browser
beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  const id = await seedPublic(db, 'talk', 1, 'Talk')
  const key = `${id}/0/lease`
  await platform.env.UPLOADS.put(key, SLIDES)
  await drizzle(db)
    .insert(uploadFiles)
    .values({
      deployment_id: id,
      id: '0',
      path: 'index.html',
      size: SLIDES.length,
      sha256: 'a'.repeat(64),
      media_type: 'text/html; charset=utf-8',
      object_key: key,
    })
  const lines = Array.from({ length: 12 }, (_, n) => `Line ${n}. `.repeat(40))
  await keepArticle(db, {
    deckId: 'talk',
    status: 'published',
    citations: [],
    now: 5,
    body: [
      ...lines,
      `${TEST_ORIGIN}/@owner/talk/3`,
      `${TEST_ORIGIN}/@owner/talk/5`,
      ...lines,
    ].join('\n\n'),
  })
  browser = await openTestBrowser()
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
}, 60_000)

/** The page of the slides, with page three of the article on the screen. */
async function opened(
  width: number,
  hold?: Promise<void>,
  path = '/@owner/talk',
) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width, height: 800 },
  })
  const { page } = await openPage(browser, env, path, {
    context,
    contentHost: 'content.example',
    waitUntil: 'commit',
    hold: (_method, path) => (path === '/' ? hold : undefined),
  })
  await stylesApplied(page)
  // Before that a press on a page of the article would leave for its address.
  await pageReady(page)
  const three = page.locator('[data-article-frame-page="3"]')
  await three.scrollIntoViewIfNeeded()
  if (!hold)
    await expect
      .poll(
        () => three.frameLocator('iframe').locator('h1').textContent(),
        POLL,
      )
      .toBe('Page 3')
  return page
}

/** Presses a page of the article, and tells where it sets out from and where it comes to. */
const pressed = (page: Page, number = 3) =>
  page.evaluate((number) => {
    const box = (element: Element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      // Never -0, which is not 0 to the test.
      return [left, top, width, height].map((side) => Math.round(side) + 0)
    }
    const one = document.querySelector<HTMLElement>(
      `[data-article-frame-page="${number}"]`,
    )!
    const before = box(one)
    one.querySelector<HTMLElement>('a[data-article-jump]')!.click()
    const [way] = one.getAnimations()
    if (!way) return { before }
    way.pause()
    const from = box(one)
    const slides = document.querySelector<HTMLElement>('#deck')!
    const isAlone = getComputedStyle(slides).opacity === '0'
    way.currentTime = 230
    const to = box(one)
    const [left, top, width, height] = to
    const middle = [left! + width! / 2, top! + height! / 2] as const
    const hit = document.elementFromPoint(...middle)
    one.style.pointerEvents = 'auto'
    const seen = document.elementFromPoint(...middle)
    one.style.pointerEvents = 'none'
    way.play()
    return {
      before,
      from,
      to,
      slides: box(slides),
      isAlone,
      isOver: one.contains(seen),
      letsThrough: hit === slides,
    }
  }, number)
/** The pages of the article that are not in their places. */
const away = (page: Page) =>
  page
    .locator('[data-article-frame]')
    .evaluateAll((all) =>
      all
        .filter(
          (one) =>
            one.getAnimations().length > 0 ||
            (one as HTMLElement).style.zIndex !== '',
        )
        .map((one) => (one as HTMLElement).dataset.articleFramePage),
    )
const shown = (page: Page) =>
  page.frameLocator('#deck').locator('h1').textContent()

/** The page never gives up waiting for the slides. */
const waitsForEver = (page: Page) =>
  page.evaluate(() => {
    const { setTimeout } = window
    window.setTimeout = ((run: () => void, ms?: number) =>
      ms === 1500 ? 0 : setTimeout(run, ms)) as typeof window.setTimeout
  })

test.each([1280, 390])(
  'F53-AC10: Given an article with page three of the slides on a screen %ipx wide, When it is pressed, Then it goes from there to where the slides are, as large as they are, and back to its place once they are on that page',
  async (width) => {
    const page = await opened(width)
    await expect.poll(() => shown(page), POLL).toBe('Page 1')
    await waitsForEver(page)
    const { before, from, to, slides, isAlone, isOver, letsThrough } =
      await pressed(page)
    expect(from).toEqual(before)
    expect(to).toEqual(slides)
    expect(to).not.toEqual(from)
    // The slides are not black meanwhile, nor the same page twice.
    expect(isAlone).toBe(true)
    expect(isOver).toBe(true)
    expect(letsThrough).toBe(true)
    // The slides are on the screen.
    expect(slides![1]).toBeGreaterThanOrEqual(0)
    expect(slides![1]).toBeLessThan(200)
    await expect.poll(() => away(page), POLL).toEqual([])
    expect(await shown(page)).toBe('Page 3')
    expect(await page.locator('#deck').getAttribute('style')).toBeFalsy()
    expect(new URL(page.url()).pathname).toBe('/@owner/talk/3')
    await page.context().close()
  },
)

test('F53-AC6, F53-AC8, F53-AC10: Given reduced motion, another page pressed at once, slides that are turned meanwhile, or that have not come, When a page is pressed, Then nothing moves, or no page stays away', async () => {
  const page = await opened(1280)
  await expect.poll(() => shown(page), POLL).toBe('Page 1')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await pressed(page)).toEqual({ before: expect.any(Array) })
  await expect.poll(() => shown(page), POLL).toBe('Page 3')

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await waitsForEver(page)
  // The first is still on its way.
  await page.evaluate(() =>
    document
      .querySelector<HTMLElement>('[data-article-frame-page="3"] a')!
      .click(),
  )
  await pressed(page, 5)
  expect(await away(page)).not.toContain('3')
  await expect.poll(() => shown(page), POLL).toBe('Page 5')
  await expect.poll(() => away(page), POLL).toEqual([])

  // The reader turns the slides while the page is over them.
  await page.evaluate(() => {
    const five = document.querySelector('[data-article-frame-page="5"]')!
    five.querySelector('a')!.click()
    for (const way of five.getAnimations()) way.pause()
  })
  expect(await away(page)).toEqual(['5'])
  await page
    .frameLocator('#deck')
    .locator('h1')
    .evaluate(() => (location.hash = '#6'))
  await expect.poll(() => away(page), POLL).toEqual([])
  expect(await shown(page)).toBe('Page 6')
  await page.context().close()

  // They never come: let go at the end, they would ask a service that is closing.
  // The address has their page, and nothing says that they show it.
  const never = new Promise<void>(() => {})
  const early = await opened(1280, never, '/@owner/talk/3')
  await pressed(early)
  await early.evaluate(async () => {
    const three = document.querySelector('[data-article-frame-page="3"]')!
    await Promise.all(three.getAnimations().map((way) => way.finished))
    for (let frame = 0; frame < 4; frame += 1)
      await new Promise(requestAnimationFrame)
  })
  expect(await away(early)).toEqual(['3'])
  await expect.poll(() => away(early), POLL).toEqual([])
  await early.context().close()
})
