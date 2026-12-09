import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/d1'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
  type Route,
} from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import server from '../app/routes'
import { uploadFiles } from '../db/schema'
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

const sections = Array.from(
  { length: 24 },
  (_, i) => `<section ${i ? 'hidden' : ''}>Page ${i + 1}</section>`,
).join('')
const handwritten = `<!doctype html><html><body>${sections}<script>
const current = () => Number(location.hash.slice(1)) || 1
const show = () => document.querySelectorAll('section').forEach((section,i) => section.hidden = current() !== i+1)
addEventListener('hashchange', show)
addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    location.hash = Math.max(1, Math.min(24, current() + (event.key === 'ArrowLeft' ? -1 : 1)))
})
show()
</script></body></html>`

async function store(id: string, path: string, bytes: Buffer) {
  const key = id + '/' + path
  const digest = createHash('sha256').update(bytes).digest('hex')
  await platform.env.UPLOADS.put(key, bytes)
  await drizzle(db)
    .insert(uploadFiles)
    .values({
      deployment_id: id,
      id: path,
      path,
      size: bytes.length,
      sha256: digest,
      media_type: path.endsWith('.css')
        ? 'text/css'
        : path.endsWith('.js')
          ? 'text/javascript'
          : 'text/html; charset=utf-8',
      object_key: key,
    })
}

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
  for (const [slug, html] of Object.entries({
    handwritten,
    uncounted:
      '<!doctype html><html><body><script>history.replaceState(null,"","?slide=12")</script><h1>Page twelve</h1></body></html>',
    silent: '<h1>No page report</h1>',
  })) {
    await store(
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
        await store(id, path, await readFile(join(dir, path)))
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

async function serve(route: Route) {
  const request = route.request()
  const url = new URL(request.url())
  if (url.origin !== TEST_ORIGIN && !url.hostname.endsWith('.content.example'))
    return route.abort()
  const headers = await request.allHeaders()
  if (url.origin === TEST_ORIGIN && request.resourceType() === 'script')
    delete headers.origin
  if (request.isNavigationRequest() && request.frame().parentFrame())
    headers['sec-fetch-dest'] ??= 'iframe'
  const response = await server.fetch(
    new Request(url, {
      headers,
      method: request.method(),
      body: request.postData(),
      redirect: 'manual',
    }),
    env,
  )
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  })
}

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
    await page.route('**/*', serve)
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
    .poll(async () => [
      await page.locator('.viewer-page-label').innerText(),
      new URL(page.url()).pathname,
    ])
    .toEqual([n + ' / ' + total, path])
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
  'F03-AC211, F03-AC212: Given a $slug deck, when the reader uses the row below the slide, then its localized buttons turn the deck in both directions',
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
      expect(Math.abs(bounds.y - stage.y - stage.height)).toBeLessThan(1)
      expect(bounds.height).toBe(40)
      const items = await Promise.all(
        [
          previous,
          next,
          row.getByRole('slider'),
          row.locator('.viewer-page-label'),
        ].map(box),
      )
      const label = items[3]
      expect(
        Math.abs(label.x + label.width - bounds.x - bounds.width),
      ).toBeLessThan(1)
      for (const item of items.slice(0, 2))
        expect(item).toMatchObject({ width: 40, height: 40 })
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

test('F03-AC213: Given five pages, when the reader uses keys, clicks the line or drags the thumb, then the slider and viewer report the destination', async () => {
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

test('F03-AC214, F03-AC212: Given page 12 of 24, when the viewport narrows to 390px, then the label shrinks and the row fits with full-height buttons', async () => {
  await withViewer('handwritten/12', 'ja', async (page) => {
    await expectPage(page, 'handwritten', 12, 24)
    const label = page.locator('.viewer-page-label')
    const font = () =>
      label.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    const wide = await font()
    await page.setViewportSize({ width: 390, height: 800 })
    await expect.poll(() => label.innerText()).toBe('12/24')
    expect(await font()).toBeLessThan(wide)
    const row = page.locator('.viewer-page-controls')
    const bounds = await box(row)
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390)
    const buttons = await row.getByRole('button').all()
    expect(buttons).toHaveLength(2)
    for (const button of buttons) expect((await box(button)).height).toBe(40)
  })
})

test('F03-AC213: Given the slider focused on page 1, When the reader presses a browser shortcut with a modifier, Then the slider leaves it to the browser', async () => {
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

test('F03-AC214: Given page 9 of 24, When the page turns to 10, Then the bar keeps its length although the label gains a digit', async () => {
  await withViewer('handwritten/9', 'ja', async (page) => {
    await expectPage(page, 'handwritten', 9, 24)
    const slider = page.getByRole('slider')
    const before = await box(slider)
    await page.getByRole('button', { name: '次のページ' }).click()
    await expectPage(page, 'handwritten', 10, 24)
    const after = await box(slider)
    expect([after.x, after.width]).toEqual([before.x, before.width])
  })
})

test('F03-AC215: Given a deck without a total, when only the page or neither value is known, then the right edge holds just the known number and no slider occupies the row', async () => {
  await withViewer('handwritten/12', 'ja', async (page) => {
    const label = page.locator('.viewer-page-label')
    await expectPage(page, 'handwritten', 12, 24)
    const known = await box(label)
    for (const [slug, value] of [
      ['uncounted', '12'],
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
      await expect.poll(() => label.innerText()).toBe(value)
      expect(await page.locator('.viewer-seek:visible').count()).toBe(0)
      if (value) {
        const bounds = await box(label)
        expect(
          Math.abs(bounds.x + bounds.width - known.x - known.width),
        ).toBeLessThan(1)
      }
    }
  })
})
