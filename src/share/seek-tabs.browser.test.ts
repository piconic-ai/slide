import { chromium, firefox, webkit, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import {
  signIn,
  seedPublic,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'
import { createStickyNote } from '../sticky-notes/store'
import { openTestBrowser } from '../test-open-browser'
import { pageReady } from '../test-page-ready'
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
  await createStickyNote(env.DB, {
    id: 'of-the-other',
    userId: 'other',
    deck: {
      deckId: 'handwritten',
      slug: 'handwritten',
      title: 'handwritten',
      authorHandle: 'owner',
    },
    input: { page: 20, note: 'Mine', color: 'navy' },
    now: 1,
  })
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
  expect(
    await button
      .locator('.sticky-sheet')
      .evaluate((el) => getComputedStyle(el).fill),
  ).toBe(await button.evaluate((el) => getComputedStyle(el).color))
}

test.each(['ja', 'en'] as const)(
  'F48-AC121: positioned and localized tabs turn the slides to the page of a note, and open nothing (%s)',
  async (lang) => {
    await withPage('handwritten/3', lang, reader, async (page) => {
      await painted(page)
      const tabs = page.locator('.viewer-seek-tab')
      await expect.poll(() => tabs.count()).toBe(3)
      const track = await page.getByRole('slider').boundingBox()
      const line = await page.locator('.viewer-seek-line').boundingBox()
      if (!track || !line) throw new Error('Missing seek track')
      // The line reaches past the track by the thumb's radius at each end, so
      // a tab or the thumb at either end stands on the line, not on its tip.
      expect(Math.abs(line.x - (track.x - 9))).toBeLessThan(0.5)
      expect(
        Math.abs(line.x + line.width - (track.x + track.width + 9)),
      ).toBeLessThan(0.5)
      for (const n of [3, 12, 18]) {
        const tab = page.getByRole('button', {
          name:
            lang === 'ja' ? n + ' ページの付箋へ' : 'To the note on page ' + n,
          exact: true,
        })
        const bounds = await tab.boundingBox()
        if (!bounds) throw new Error('Missing tab ' + n)
        expect(bounds).toMatchObject({ width: 28, height: 28 })
        expect(
          Math.abs(bounds.x + 14 - track.x - (track.width * (n - 1)) / 23),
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
        .click({ position: { x: (track.width * 6) / 23, y: 20 } })
      await expect
        .poll(() => page.locator('.viewer-page-label').innerText())
        .toBe('7 / 24')
      await tabs.nth(1).click()
      await expect
        .poll(() => page.locator('.viewer-page-label').innerText())
        .toBe('12 / 24')
      expect(new URL(page.url()).pathname).toBe('/@owner/handwritten/12')
      expect(await page.locator('dialog[open]').count()).toBe(0)
    })
  },
)

test('F48-AC121: Given the current page has a tab, When the page changes, Then the thumb and the tab share one position', async () => {
  await withPage('handwritten/3', 'ja', reader, async (page) => {
    const tab = page.locator('.viewer-seek-tab[data-current]')
    await tab.waitFor()
    const track = (await page.getByRole('slider').boundingBox())!
    const fill = (await page.locator('.viewer-seek-fill').boundingBox())!
    const at = (await tab.boundingBox())!
    // The fill ends where the thumb sits; the tab is centered on that point.
    expect(Math.abs(fill.x + fill.width - (at.x + at.width / 2))).toBeLessThan(
      1,
    )
    expect(
      Math.abs(fill.x + fill.width - (track.x + (track.width * 2) / 23)),
    ).toBeLessThan(1)
  })
})

test('F48-AC121: Given a note tab, When it is pressed, Then it stays where it is until released', async () => {
  await withPage('handwritten/3', 'ja', reader, async (page) => {
    const tab = page.locator('.viewer-seek-tab').nth(1)
    await tab.waitFor()
    const centre = async () => {
      const box = (await tab.boundingBox())!
      return box.x + box.width / 2
    }
    const before = await centre()
    const box = (await tab.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    // A button's pressed state is a transform: wait for it to settle, then look.
    await tab.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    )
    expect(Math.abs((await centre()) - before)).toBeLessThan(1)
    await page.mouse.up()
  })
})

test('F48-AC121: adjacent notes regroup on resize and lead to the first of their pages', async () => {
  await withPage('adjacent', 'ja', reader, async (page) => {
    const tabs = page.locator('.viewer-seek-tab')
    await expect.poll(() => tabs.count()).toBe(2)
    await page.setViewportSize({ width: 390, height: 800 })
    const merged = page.getByRole('button', { name: '3・4 ページの付箋へ' })
    await merged.waitFor()
    expect(await tabs.count()).toBe(1)
    expect(await merged.getAttribute('data-merged')).toBe('')
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect.poll(() => tabs.count()).toBe(2)
    await page.setViewportSize({ width: 390, height: 800 })
    await merged.press('Enter')
    await expect
      .poll(() => new URL(page.url()).pathname)
      .toBe('/@owner/adjacent/3')
  })
})

test.each(['uncounted', 'unmarked'])(
  'F48-AC90: unknown total shows only the current note on the trigger (%s)',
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
        await pageReady(page)
        // The notes of who is signed in are there once their own tab is.
        const tabs = page.locator('.viewer-seek-tab')
        if (identity === 'other') await tabs.first().waitFor()
        expect(
          await tabs.evaluateAll((all) =>
            all.map((tab) => tab.getAttribute('data-page')),
          ),
        ).toEqual(identity === 'other' ? ['20'] : [])
        expect(
          await page.locator('.sticky-trigger[data-has-note]').count(),
        ).toBe(0)
      },
    )
  },
)
