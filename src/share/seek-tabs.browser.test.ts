import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import { applyMigrations } from '../db/test-migrations'
import {
  signIn,
  seedPublic,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'
import { createStickyNote } from '../sticky-notes/store'
import { openTestBrowser } from '../test-open-browser'
import { handwritten, serve, store } from './test-page-nav-browser'

const platform = await getPlatformProxy<Env>({ persist: false })
const limiter = { limit: async () => ({ success: true }) }
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  VIEWER_RATE_LIMITER: limiter,
  CONTENT_RATE_LIMITER: limiter,
} as unknown as Env
let browser: Browser
let reader: string
let other: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  reader = await signIn(env, 'reader', { id: 'reader' })
  other = await signIn(env, 'other', { id: 'other' })
  for (const [slug, pages] of Object.entries({
    handwritten: [3, 12, 18],
    adjacent: [3, 4],
    uncounted: [12],
    unmarked: [3],
  })) {
    const id = await seedPublic(env.DB, slug, 1, slug)
    const html = ['uncounted', 'unmarked'].includes(slug)
      ? '<!doctype html><script>history.replaceState(null,"","?slide=12")</script><h1>Page twelve</h1>'
      : handwritten
    await store(env, id, 'index.html', Buffer.from(html))
    for (const page of pages)
      await createStickyNote(env.DB, {
        id: slug + '-' + page,
        userId: 'reader',
        deck: { deckId: slug, slug, title: slug, authorHandle: 'owner' },
        input: {
          page,
          note: 'Memo ' + page,
          color: page === 3 ? 'green' : 'navy',
        },
        now: page,
      })
  }
  browser = await openTestBrowser(
    { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'] ??
      chromium,
  )
}, 60000)
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function withPage(
  path: string,
  lang: 'ja' | 'en',
  cookie: string | undefined,
  run: (page: Page) => Promise<void>,
) {
  const page = await browser.newPage({
    locale: lang,
    viewport: { width: 1280, height: 800 },
  })
  try {
    await page.route('**/*', (route) => serve(route, env, cookie))
    await page.goto(TEST_ORIGIN + '/@owner/' + path + '?lang=' + lang)
    await run(page)
  } finally {
    await page.close()
  }
}

async function expectMemo(page: Page, n: number, color: string) {
  const dialog = page.locator('dialog.sticky-dialog[open]')
  await expect
    .poll(() => dialog.locator('textarea').inputValue())
    .toBe('Memo ' + n)
  await expect
    .poll(() => dialog.locator('.note-card').getAttribute('data-color'))
    .toBe(color)
}

async function painted(page: Page) {
  const button = page.locator('.sticky-trigger[data-has-note]')
  await button.waitFor()
  const foreground = await page
    .locator('.viewer-page-controls > button')
    .first()
    .evaluate((el) => getComputedStyle(el).color)
  expect(
    await button.evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe(foreground)
}

test.each(['ja', 'en'] as const)(
  'F48-AC63: positioned and localized note tabs open the saved page (%s)',
  async (lang) => {
    await withPage('handwritten/3', lang, reader, async (page) => {
      await painted(page)
      const tabs = page.locator('.viewer-seek-tab')
      await expect.poll(() => tabs.count()).toBe(3)
      const line = await page.locator('.viewer-seek-line').boundingBox()
      if (!line) throw new Error('Missing seek line')
      for (const n of [3, 12, 18]) {
        const tab = page.getByRole('button', {
          name:
            lang === 'ja'
              ? n + ' ページの付箋を開く'
              : 'Open the note on page ' + n,
          exact: true,
        })
        const bounds = await tab.boundingBox()
        if (!bounds) throw new Error('Missing tab ' + n)
        expect(bounds).toMatchObject({ width: 28, height: 28 })
        expect(
          Math.abs(bounds.x + 14 - line.x - (line.width * (n - 1)) / 23),
        ).toBeLessThan(1)
        const colors = await tab.evaluate(
          (el, token) => {
            const probe = document.createElement('span')
            probe.style.color = 'var(' + token + ')'
            el.appendChild(probe)
            const result = [
              getComputedStyle(el, '::after').backgroundColor,
              getComputedStyle(probe).color,
            ]
            probe.remove()
            return result
          },
          n === 3 ? '--foreground' : '--muted-foreground',
        )
        expect(colors[0]).toBe(colors[1])
        // Only the current page's tab announces itself as current.
        expect(await tab.getAttribute('aria-current')).toBe(
          n === 3 ? 'true' : null,
        )
      }
      expect(await page.locator('.viewer .viewer-sticky-notes').count()).toBe(0)
      expect(await page.locator('.viewer').innerText()).not.toMatch(
        /付箋\s*1\s*2\s*3/,
      )
      await page
        .getByRole('slider')
        .click({ position: { x: (line.width * 6) / 23, y: 20 } })
      await expect
        .poll(() => page.locator('.viewer-page-label').innerText())
        .toBe('7 / 24')
      await tabs.nth(1).click()
      await expect
        .poll(() => page.locator('.viewer-page-label').innerText())
        .toBe('12 / 24')
      expect(new URL(page.url()).pathname).toBe('/@owner/handwritten/12')
      await expectMemo(page, 12, 'navy')
    })
  },
)

test('F48-AC63: adjacent notes regroup on resize and open the first saved page', async () => {
  await withPage('adjacent', 'ja', reader, async (page) => {
    const tabs = page.locator('.viewer-seek-tab')
    await expect.poll(() => tabs.count()).toBe(2)
    await page.setViewportSize({ width: 390, height: 800 })
    const merged = page.getByRole('button', { name: '3・4 ページの付箋を開く' })
    await merged.waitFor()
    expect(await tabs.count()).toBe(1)
    expect(await merged.getAttribute('data-merged')).toBe('')
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect.poll(() => tabs.count()).toBe(2)
    await page.setViewportSize({ width: 390, height: 800 })
    await merged.press('Enter')
    await expectMemo(page, 3, 'green')
    expect(new URL(page.url()).pathname).toBe('/@owner/adjacent/3')
  })
})

test.each(['uncounted', 'unmarked'])(
  'F48-AC65: unknown total shows only the current note on the trigger (%s)',
  async (slug) => {
    await withPage(slug, 'ja', reader, async (page) => {
      await page.locator('.viewer[data-sticky-pages]').waitFor()
      await expect
        .poll(() => page.locator('.viewer-page-label').innerText())
        .toBe('12')
      expect(await page.locator('.viewer-seek-tab').count()).toBe(0)
      if (slug === 'unmarked')
        expect(
          await page.locator('.sticky-trigger[data-has-note]').count(),
        ).toBe(0)
      else {
        await painted(page)
        await page.locator('.sticky-trigger').click()
        await expectMemo(page, 12, 'navy')
      }
    })
  },
)

test.each(['anonymous', 'other'])(
  'F48-AC8: %s reader sees no private marks',
  async (identity) => {
    await withPage(
      'handwritten/3',
      'ja',
      identity === 'other' ? other : undefined,
      async (page) => {
        await expect
          .poll(() => page.locator('.viewer-page-label').innerText())
          .toBe('3 / 24')
        await page.waitForLoadState('networkidle')
        expect(
          await page
            .locator('.viewer-seek-tab,.sticky-trigger[data-has-note]')
            .count(),
        ).toBe(0)
      },
    )
  },
)
