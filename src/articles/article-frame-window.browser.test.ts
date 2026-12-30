import { afterAll, beforeAll, expect, test } from 'vitest'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { serve, store } from '../share/test-page-nav-browser'
import { openTestBrowser } from '../test-open-browser'
import { stylesApplied } from '../test-page-ready'
import { getPlatformProxy } from '../test-platform'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
Object.assign(env, { CONTENT_ORIGIN: 'https://content.example' })
const viewer = TEST_ORIGIN + '/@owner/talk'
const pages = Array.from({ length: 25 }, (_, index) => index + 1)
const slides = `<!doctype html><html><body>
  ${pages.map((n) => `<section hidden>Page ${n}</section>`).join('')}
  <script>
    const page = Number(location.hash.slice(1)) || 1
    document.querySelectorAll('section')[page - 1].hidden = false
  </script>
</body></html>`

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  const id = await seedPublic(env.DB, 'talk', 1, 'Talk')
  await store(env, id, 'index.html', Buffer.from(slides))
  await keepArticle(env.DB, {
    deckId: 'talk',
    body: pages.map((n) => viewer + '/' + n).join('\n\n'),
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

test('F50-AC211 F26-AC118: Given 25 distinct embedded pages, When the reader scrolls through the article, Then only two nearby frames start together and every page is readable', async () => {
  const browser = await openTestBrowser()
  const gate = Promise.withResolvers<void>()
  try {
    const page = await browser.newPage({
      locale: 'en',
      viewport: { width: 1280, height: 1200 },
    })
    let held = 0
    await page.addInitScript(() => {
      if (window !== window.top) return
      const loading = new Set<Node>()
      let peak = 0
      const finish = (event: Event) => {
        if (event.target instanceof HTMLIFrameElement)
          loading.delete(event.target)
      }
      document.addEventListener('load', finish, true)
      document.addEventListener('error', finish, true)
      // Track the entire load, including frames removed before they respond.
      new MutationObserver((records) => {
        for (const record of records) {
          if (
            !(record.target instanceof Element) ||
            !record.target.matches('div[data-article-frame]')
          )
            continue
          for (const node of record.removedNodes) loading.delete(node)
          for (const node of record.addedNodes) {
            if (node instanceof HTMLIFrameElement) loading.add(node)
          }
          peak = Math.max(peak, loading.size)
          document.documentElement.dataset.peakArticleLoads = String(peak)
        }
      }).observe(document, { childList: true, subtree: true })
    })
    await page.route('**/*', (route) => serve(route, env))
    await page.route('https://*.content.example/**', async (route) => {
      const request = route.request()
      if (request.resourceType() === 'document') {
        const element = await request.frame().frameElement()
        if (
          await element.evaluate((el) =>
            el.parentElement?.hasAttribute('data-article-frame'),
          )
        ) {
          held++
          await gate.promise
        }
      }
      await route.fallback()
    })
    await page.goto(viewer + '?lang=en', { waitUntil: 'domcontentloaded' })
    await stylesApplied(page)
    const boxes = page.locator('div[data-article-frame]')
    expect(await boxes.count()).toBe(25)
    await expect.poll(() => held).toBe(2)
    const nearby = () =>
      boxes.evaluateAll((items) =>
        items
          .filter((item) => {
            const { top, bottom } = item.getBoundingClientRect()
            return bottom >= -innerHeight && top <= 2 * innerHeight
          })
          .map((item) => item.getAttribute('data-article-frame-page')),
      )
    expect((await nearby()).length).toBeGreaterThan(2)
    expect(await boxes.locator('iframe').count()).toBe(2)
    expect(await boxes.last().locator('iframe').count()).toBe(0)
    gate.resolve()
    await page.unroute('https://*.content.example/**')
    await expect
      .poll(() =>
        boxes.evaluateAll((items) =>
          items
            .filter((item) => item.querySelector('iframe'))
            .map((item) => item.getAttribute('data-article-frame-page')),
        ),
      )
      .toEqual(await nearby())
    for (const n of pages) {
      const box = boxes.nth(n - 1)
      await box.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const section = box.frameLocator('iframe').locator('section:visible')
      await expect.poll(() => section.allTextContents()).toEqual([`Page ${n}`])
    }
    expect(
      await page.locator('html').getAttribute('data-peak-article-loads'),
    ).toBe('2')
    expect(await boxes.first().locator('iframe').count()).toBe(0)
    expect(await boxes.first().locator('a[data-article-jump]').count()).toBe(1)
    // The link is what a press on the box reaches, also with no script (F26-AC122).
    expect(
      await boxes.last().evaluate((box) => {
        const { left, top, width, height } = box.getBoundingClientRect()
        return document
          .elementFromPoint(left + width / 2, top + height / 2)
          ?.matches('a[data-article-jump="25"][href$="/25"]')
      }),
    ).toBe(true)
    expect(await page.locator('.article-embed-caption').count()).toBe(25)
  } finally {
    gate.resolve()
    await browser.close()
  }
}, 30_000)
