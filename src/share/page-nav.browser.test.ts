import { pageTold } from './test-page-nav'
import { handwritten, serve, store } from './test-page-nav-browser'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const limiter = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  VIEWER_RATE_LIMITER: limiter,
  CONTENT_RATE_LIMITER: limiter,
} as unknown as Env
let browser: Browser

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  for (const [slug, html] of Object.entries({
    handwritten,
    uncounted:
      '<!doctype html><html><body><script>history.replaceState(null,"","?slide=12")</script><h1>Page twelve</h1></body></html>',
    silent: '<h1>No page report</h1>',
    leaving: handwritten.replace(
      '</body>',
      '<button onclick="parent.focus()">Leave</button></body>',
    ),
  })) {
    await store(
      platform.env,
      await seedPublic(db, slug, 1, slug),
      'index.html',
      Buffer.from(html),
    )
  }
  for (const slug of ['marp', 'revealjs']) {
    const id = await seedPublic(db, slug, 1, slug)
    const dir = join('scripts/fixtures/tools', slug, 'dist')
    for (const path of await readdir(dir, { recursive: true })) {
      if (/\.(html|js|css)$/.test(path))
        await store(platform.env, id, path, await readFile(join(dir, path)))
    }
  }
  const engine = { chromium, firefox, webkit }[
    process.env.BROWSER ?? 'chromium'
  ]
  if (!engine) throw new Error('Unknown BROWSER: ' + process.env.BROWSER)
  browser = await openTestBrowser(engine)
}, 60000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function withViewer(
  path: string,
  lang: 'ja' | 'en',
  use: (page: Page) => Promise<void>,
) {
  const page = await browser.newPage({
    locale: lang,
    viewport: { width: 1280, height: 800 },
  })
  try {
    await page.route('**/*', (route) => serve(route, env))
    await page.goto(TEST_ORIGIN + '/@owner/' + path + '?lang=' + lang)
    await use(page)
  } finally {
    await page.close()
  }
}

async function box(locator: Locator) {
  const bounds = await locator.boundingBox()
  if (!bounds) throw new Error('No layout box for ' + locator)
  return bounds
}

async function expectPage(page: Page, slug: string, n: number, total: number) {
  const path = '/@owner/' + slug + (n === 1 ? '' : '/' + n)
  await expect
    .poll(async () => [await pageTold(page), new URL(page.url()).pathname])
    .toEqual([n + '/' + total, path])
}

test.each([
  {
    slug: 'handwritten',
    total: 24,
    lang: 'ja',
    shown: 'section:not([hidden])',
    second: 'Page 2',
    first: 'Page 1',
  },
  {
    slug: 'marp',
    total: 5,
    lang: 'en',
    shown: '.bespoke-marp-active section',
    second: 'bravo',
    first: 'alpha',
  },
  {
    slug: 'revealjs',
    total: 5,
    lang: 'ja',
    shown: '.slides > section.present',
    second: 'bravo',
    first: 'alpha',
  },
] as const)(
  'F03-AC283, F03-AC246: Given a $slug deck, when the reader uses the row below the slide, then its localized buttons turn the deck in both directions',
  async ({ slug, total, lang, shown, first, second }) => {
    await withViewer(slug, lang, async (page) => {
      await expectPage(page, slug, 1, total)
      const row = page.locator('.viewer-nav > .viewer-page-controls')
      const previous = row.getByRole('button', {
        name: lang === 'ja' ? '前のページ' : 'Previous page',
        exact: true,
      })
      const next = row.getByRole('button', {
        name: lang === 'ja' ? '次のページ' : 'Next page',
        exact: true,
      })
      const bounds = await box(row)
      const stage = await box(page.locator('.stage'))
      const gap = bounds.y - stage.y - stage.height
      expect(gap).toBeGreaterThan(-1)
      expect(gap).toBeLessThan(5)
      expect(bounds.height).toBe(48)
      const items = await Promise.all(
        [previous, next, row.getByRole('slider')].map(box),
      )
      // The bar goes on to the end of the row, but for the 19px that its line has there.
      const bar = items[2]
      expect(bar.x + bar.width).toBeCloseTo(bounds.x + bounds.width - 19, 0)
      // No number is seen, in the row or beside it.
      expect(await page.locator('.viewer-nav').innerText()).not.toMatch(/[0-9]/)
      for (const item of items.slice(0, 2))
        expect(item).toMatchObject({ width: 44, height: 44 })
      for (const [i, item] of items.entries()) {
        expect(item.y).toBeGreaterThanOrEqual(bounds.y)
        expect(item.y + item.height).toBeLessThanOrEqual(
          bounds.y + bounds.height,
        )
        if (i)
          expect(item.x).toBeGreaterThanOrEqual(
            items[i - 1].x + items[i - 1].width,
          )
      }
      const visible = page.frameLocator('#deck').locator(shown)
      await expect.poll(() => visible.textContent()).toContain(first)
      await next.click()
      await expectPage(page, slug, 2, total)
      await expect.poll(() => visible.textContent()).toContain(second)
      await previous.click()
      await expectPage(page, slug, 1, total)
      await expect.poll(() => visible.textContent()).toContain(first)
    })
  },
)

test('F03-AC247: Given five pages, when the reader uses keys, clicks the line or drags the thumb, then the slider and viewer report the destination', async () => {
  await withViewer('revealjs', 'en', async (page) => {
    const slider = page.getByRole('slider')
    await slider.waitFor()
    expect(await slider.getAttribute('aria-valuemin')).toBe('1')
    expect(await slider.getAttribute('aria-valuemax')).toBe('5')
    async function at(n: number) {
      await expectPage(page, 'revealjs', n, 5)
      await expect
        .poll(() => slider.getAttribute('aria-valuenow'))
        .toBe(String(n))
    }
    await at(1)
    await slider.focus()
    for (const [key, n] of [
      ['ArrowRight', 2],
      ['ArrowLeft', 1],
      ['End', 5],
      ['Home', 1],
    ] as const) {
      await page.keyboard.press(key)
      await at(n)
      expect(await slider.evaluate((el) => el === document.activeElement)).toBe(
        true,
      )
    }
    const line = await box(slider.locator('.viewer-seek-line'))
    // It goes past the pages by half the thumb, or the thumb would hang off its ends.
    const track = await box(slider)
    expect(line.x).toBeCloseTo(track.x - 9, 0)
    expect(line.width).toBeCloseTo(track.width + 18, 0)
    const y = line.y + line.height / 2
    await page.mouse.click(line.x + line.width / 2, y)
    await at(3)
    const fill = await box(slider.locator('.viewer-seek-fill'))
    await page.mouse.move(fill.x + fill.width, y)
    await page.mouse.down()
    await page.mouse.move(line.x + line.width * 0.75, y, { steps: 5 })
    await page.mouse.up()
    await at(4)
  })
})

test('F03-AC284, F03-AC246: Given page 12 of 24, when the viewport narrows to 390px, then the row fits with full-height buttons, and the page is told in words alone', async () => {
  await withViewer('handwritten/12', 'ja', async (page) => {
    await expectPage(page, 'handwritten', 12, 24)
    const row = page.locator('.viewer-page-controls')
    async function expectWords() {
      expect(
        await page.getByRole('slider').getAttribute('aria-valuetext'),
      ).toBe('24 ページ中 12 ページ目')
      expect(await row.innerText()).not.toMatch(/[0-9]/)
    }
    await expectWords()
    await page.setViewportSize({ width: 390, height: 800 })
    const bounds = await box(row)
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390)
    const buttons = await row.getByRole('button').all()
    expect(buttons).toHaveLength(2)
    for (const button of buttons) expect((await box(button)).height).toBe(44)
    await expectWords()
  })
})

test('F03-AC247: Given the slider focused on page 1, When the reader presses a browser shortcut with a modifier, Then the slider leaves it to the browser', async () => {
  await withViewer('revealjs', 'en', async (page) => {
    const slider = page.getByRole('slider')
    await slider.waitFor()
    await expectPage(page, 'revealjs', 1, 5)
    await slider.focus()
    const keys = await slider.evaluate(
      (el) =>
        new Promise<boolean[]>((resolve) => {
          const seen: boolean[] = []
          el.addEventListener('keydown', (event) => {
            queueMicrotask(() => {
              seen.push(event.defaultPrevented)
              if (seen.length === 2) resolve(seen)
            })
          })
          el.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'ArrowRight',
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            }),
          )
          el.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'ArrowRight',
              bubbles: true,
              cancelable: true,
            }),
          )
        }),
    )
    // The shortcut is not taken; the plain arrow is.
    expect(keys).toEqual([false, true])
  })
})

test('F03-AC284: Given a deck without a total, when only the page or neither value is known, then the page alone is told in words, and no slider occupies the row', async () => {
  await withViewer('handwritten/12', 'ja', async (page) => {
    await expectPage(page, 'handwritten', 12, 24)
    const row = page.locator('.viewer-page-controls')
    const known = await box(row)
    for (const [slug, value] of [
      ['uncounted', '12 ページ目'],
      ['silent', ''],
    ]) {
      await page.goto(TEST_ORIGIN + '/@owner/' + slug)
      await page.locator('iframe[data-viewer-page-listening]').waitFor()
      await page
        .frameLocator('#deck')
        .getByText(slug === 'silent' ? 'No page report' : 'Page twelve', {
          exact: true,
        })
        .waitFor()
      await expect
        .poll(() => row.locator('.visually-hidden').textContent())
        .toBe(value)
      expect(await page.locator('.viewer-seek:visible').count()).toBe(0)
      expect(await box(row)).toEqual(known)
    }
  })
})

test('F03-AC275: Given slides that come only once their page is at work, When nobody has gone to anything on it and a key is pressed, Then it turns the slides', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  try {
    const slides = Promise.withResolvers<void>()
    await page.route('**/*', async (route) => {
      const request = route.request()
      const isSlides =
        request.isNavigationRequest() && request.frame().parentFrame()
      if (isSlides) await slides.promise
      await serve(route, env)
    })
    await page.goto(TEST_ORIGIN + '/@owner/handwritten/3?lang=ja', {
      waitUntil: 'commit',
    })
    await page.waitForFunction(() => document.activeElement?.id === 'deck')
    slides.resolve()
    await expectPage(page, 'handwritten', 3, 24)
    const frame = page.frames().find((child) => child.parentFrame())!
    await expect
      .poll(() => frame.evaluate(() => document.hasFocus()))
      .toBe(true)
    await page.keyboard.press('ArrowRight')
    await expectPage(page, 'handwritten', 4, 24)
  } finally {
    await page.close()
  }
})

test('F03-AC275: Given slides that have the keys, When the browser hands them back to the page and the reader has gone nowhere, Then they still turn the slides', async () => {
  await withViewer('leaving/3', 'ja', async (page) => {
    await expectPage(page, 'leaving', 3, 24)
    const frame = page.frames().find((child) => child.parentFrame())!
    const isWithSlides = () => frame.evaluate(() => document.hasFocus())
    await expect.poll(isWithSlides).toBe(true)
    // As Chromium does once more while the process of the slides starts.
    await page.evaluate(() =>
      addEventListener('focus', () => (document.body.dataset.back = '')),
    )
    await frame.evaluate(() => document.querySelector('button')!.click())
    await page.locator('body[data-back]').waitFor()
    await expect.poll(isWithSlides).toBe(true)
    await page.keyboard.press('ArrowRight')
    await expectPage(page, 'leaving', 4, 24)
  })
})
