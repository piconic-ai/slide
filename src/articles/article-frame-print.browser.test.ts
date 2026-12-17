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
const slug = 'a'.repeat(60)
const viewer = TEST_ORIGIN + '/@owner/' + slug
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
  const id = await seedPublic(env.DB, slug, 1, 'Talk')
  await store(env, id, 'index.html', Buffer.from(slides))
  await keepArticle(env.DB, {
    deckId: slug,
    body: pages.map((n) => viewer + '/' + n).join('\n\n'),
    status: 'published',
    citations: [],
    now: 5,
  })
})
afterAll(() => platform.dispose())

test('F26-AC121, F26-AC125: Given 25 embedded pages, When a reader switches to print and back, Then all captions and wrapped URLs replace frames only in print without starting distant frames', async () => {
  const browser = await openTestBrowser()
  const gate = Promise.withResolvers<void>()
  try {
    const page = await browser.newPage({
      locale: 'en',
      viewport: { width: 320, height: 900 },
    })
    const started: string[] = []
    await page.route('**/*', (route) => serve(route, env))
    await page.route('https://*.content.example/**', async (route) => {
      const request = route.request()
      if (request.resourceType() === 'document') {
        const element = await request.frame().frameElement()
        const number = await element.evaluate((el) =>
          el.parentElement?.getAttribute('data-article-frame-page'),
        )
        if (number) {
          started.push(number)
          await gate.promise
        }
      }
      await route.fallback()
    })
    await page.goto(viewer + '?lang=en', { waitUntil: 'domcontentloaded' })
    await stylesApplied(page)
    const boxes = page.locator('div[data-article-frame]')
    const frames = boxes.locator('iframe')
    await expect.poll(() => started.length).toBe(2)
    expect(await frames.count()).toBe(2)
    const initial = [...started]
    await page.emulateMedia({ media: 'print' })
    // Let the resize observer and its scheduled frame measurement run.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    const printed = await boxes.evaluateAll((items) => {
      const visible = (el: HTMLElement) => {
        const rect = el.getBoundingClientRect()
        return (
          getComputedStyle(el).display !== 'none' &&
          rect.width > 0 &&
          rect.height > 0
        )
      }
      return items.map((box) => {
        const caption = box.parentElement!.querySelector<HTMLElement>(
          '.article-embed-caption',
        )!
        const url = box.querySelector<HTMLElement>('.article-embed-print-url')!
        return {
          caption: visible(caption) && caption.innerText,
          url: visible(url) && url.innerText,
          fits:
            url.scrollWidth <= url.clientWidth &&
            url.clientWidth <= box.clientWidth &&
            box.clientWidth <= innerWidth,
          wrapped:
            url.clientHeight > parseFloat(getComputedStyle(url).lineHeight),
        }
      })
    })
    expect(printed).toEqual(
      pages.map((n) => ({
        caption: `Page ${n} · press to move the slides to it`,
        url: `${viewer}/${n}`,
        fits: true,
        wrapped: true,
      })),
    )
    const distant = await boxes
      .last()
      .evaluate((el) => el.getBoundingClientRect().top > 2 * innerHeight)
    expect(distant).toBe(true)
    expect(
      await frames.evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).display),
      ),
    ).toEqual(['none', 'none'])
    expect(await boxes.last().locator('iframe').count()).toBe(0)
    expect(started).toEqual(initial)
    await page.emulateMedia({ media: 'screen' })
    const urls = boxes.locator('.article-embed-print-url')
    expect(
      await urls.evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).display),
      ),
    ).toEqual(pages.map(() => 'none'))
    const screenText = await page.locator('.article-text').innerText()
    expect(screenText).not.toContain(viewer)
    const links = page.getByRole('link', {
      name: /^Move the slides to page \d+$/,
    })
    expect(await links.count()).toBe(25)
    expect(await frames.count()).toBe(2)
    expect(started).toEqual(initial)
  } finally {
    gate.resolve()
    await browser.close()
  }
}, 30_000)
