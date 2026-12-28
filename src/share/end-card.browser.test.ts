import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type Locator,
  type Page,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import { pageScript } from '../pages/script'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { openTestBrowser } from '../test-open-browser'
import {
  seedPublic,
  signIn,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let browser: Browser
let cookie: string
beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env)
  await seedPublic(env.DB, 'talk', 1, 'Talk')
  browser = await openTestBrowser(
    { chromium, firefox, webkit }[process.env.BROWSER ?? 'chromium'] ??
      chromium,
  )
})
afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

async function withViewer(
  signedIn: boolean,
  run: (page: Page) => Promise<void>,
  deck = '<!doctype html><title>Test deck</title>',
) {
  const page = await browser.newPage()
  try {
    await page.route('**/*', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.hostname.endsWith('.content.example'))
        return route.fulfill({
          contentType: 'text/html',
          body: deck,
        })
      if (url.origin !== TEST_ORIGIN) return route.abort()
      const headers = await req.allHeaders()
      if (signedIn) headers.cookie = cookie
      if (req.resourceType() === 'script') delete headers.origin
      const response = await server.fetch(
        new Request(url, {
          method: req.method(),
          headers,
          body: req.postData(),
          redirect: 'manual',
        }),
        env,
      )
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    await page.goto(TEST_ORIGIN + '/@owner/talk')
    await run(page)
  } finally {
    await page.close()
  }
}
async function report(page: Page, at: number, total?: number) {
  await page.locator('iframe[data-viewer-page-listening]').waitFor()
  await page
    .frameLocator('#deck')
    .locator('body')
    .evaluate((_, data) => parent.postMessage(data, '*'), {
      type: 'slide:page',
      page: at,
      total,
    })
  await expect
    .poll(() => page.locator('.viewer').getAttribute('data-current-slide'))
    .toBe('/@owner/talk' + (at === 1 ? '' : '/' + at))
}
const dialog = (page: Page) => page.locator('.end-card')
test('F48-AC22/33/38: Given an unknown total or a brief final page visit, when time passes then the card stays hidden; a full visit opens it until dismissed', async () => {
  await withViewer(false, async (page) => {
    await report(page, 2)
    await page.waitForTimeout(1200)
    expect(await dialog(page).isVisible()).toBe(false)
    await report(page, 2, 2)
    await page.waitForTimeout(300)
    await report(page, 1, 2)
    await page.waitForTimeout(1100)
    expect(await dialog(page).isVisible()).toBe(false)
    await report(page, 2, 2)
    await dialog(page).waitFor()
    expect(
      await dialog(page).evaluate((el) => el === document.activeElement),
    ).toBe(true)
    await page.keyboard.press('Escape')
    await report(page, 1, 2)
    await report(page, 2, 2)
    await page.waitForTimeout(1200)
    expect(await dialog(page).isVisible()).toBe(false)
  })
})
test.each([
  [1280, 601],
  [961, 700],
  [960, 700],
  [390, 320],
  [320, 320],
])(
  'F48-AC33, F48-AC37, F48-AC125: Given a single page and a window of %ix%i, when the card appears then all of it stands on the slides, or where they are too small on the whole screen, and the close control can be reached',
  async (width, height) => {
    await withViewer(false, async (page) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await report(page, 1, 1)
      await dialog(page).waitFor()
      const onSlides = width > 960
      const layout = await dialog(page).evaluate((el) => ({
        position: getComputedStyle(el).position,
        direction: getComputedStyle(el).flexDirection,
        overflow: el.scrollWidth - el.clientWidth,
      }))
      expect(layout).toEqual({
        position: onSlides ? 'absolute' : 'fixed',
        direction: 'column',
        overflow: 0,
      })
      expect(
        await dialog(page).evaluate((el) => getComputedStyle(el).animationName),
      ).toBe('none')
      const close = dialog(page).locator('.end-close')
      if (onSlides) {
        const stage = (await page.locator('.stage').boundingBox())!
        const first = (await dialog(page)
          .locator('.end-actions')
          .boundingBox())!
        const last = (await close.boundingBox())!
        expect(first.y).toBeGreaterThanOrEqual(stage.y)
        expect(last.y + last.height).toBeLessThanOrEqual(stage.y + stage.height)
      } else {
        // Scrolling the card if it does not fit.
        await close.scrollIntoViewIfNeeded()
        const last = (await close.boundingBox())!
        expect(last.y + last.height).toBeLessThanOrEqual(height)
      }
      await close.click()
      expect(await dialog(page).isVisible()).toBe(false)
    })
  },
)
test('F48-AC124: Given an empty card, when the reader writes, writes on and empties it, then there is one note on the last page throughout, and none after', async () => {
  await withViewer(true, async (page) => {
    const list = () =>
      page.evaluate(async () => {
        const response = await fetch('/api/sticky-notes/owner/talk')
        if (!response.ok) throw new Error(String(response.status))
        const result = (await response.json()) as {
          notes: { id: string; note: string; page: number }[]
        }
        return result.notes.map(({ id, note, page }) => ({ id, note, page }))
      })
    await report(page, 2, 2)
    const card = dialog(page)
    await card.waitFor()
    const memo = card.locator('textarea')
    expect(await memo.inputValue()).toBe('')
    await memo.fill('first')
    await card.getByRole('status').filter({ hasText: /\S/ }).waitFor()
    const [first] = await list()
    expect(first).toMatchObject({ note: 'first', page: 2 })
    // The rest is kept as the card closes.
    await memo.fill('first, and more')
    await card.locator('.end-close').click()
    await expect
      .poll(list)
      .toEqual([{ id: first.id, note: 'first, and more', page: 2 }])
    await page.reload()
    await report(page, 2, 2)
    await card.waitFor()
    await expect.poll(() => memo.inputValue()).toBe('first, and more')
    // An empty one goes as the card is left, and not before.
    await memo.fill('')
    await card.locator('.end-close').click()
    await expect.poll(list).toEqual([])
    await expect.poll(() => page.locator('.papers > li').count()).toBe(0)
  })
})
test('F48-AC127: Given a visitor on the last page, when they press into the memo then the login prompt returns to a card that opens immediately', async () => {
  await withViewer(false, async (page) => {
    await report(page, 3, 3)
    await dialog(page).waitFor()
    await dialog(page).locator('textarea').click()
    const link = page.locator('dialog[data-login-prompt-for=card] a')
    await link.waitFor()
    const href = await link.getAttribute('href')
    const back = new URL(href!, TEST_ORIGIN).searchParams.get('to')
    expect(back).toBe('/@owner/talk/3?sticky=card')
    expect(
      await page.locator('link[rel=canonical]').getAttribute('href'),
    ).not.toContain('sticky')
    // The sign-in entrance returns the reader to this address; the identity
    // provider itself is outside this test, so the return is opened directly.
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto(TEST_ORIGIN + back!)
    await page.waitForURL((url) => url.pathname === '/@owner/talk/3')
    await page.waitForFunction(() => !location.search.includes('sticky'))
    await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
    await report(page, 3, 3)
    await dialog(page).waitFor({ timeout: 500 })
    expect(
      await page
        .locator('.language a[hreflang]')
        .evaluateAll((links) =>
          links.every((link) => !link.getAttribute('href')?.includes('sticky')),
        ),
    ).toBe(true)
  })
})

test('F48-AC127: Given a visitor on the card, when they tab through the memo then no login prompt opens and the next control is reached', async () => {
  await withViewer(false, async (page) => {
    await report(page, 3, 3)
    await dialog(page).waitFor()
    await dialog(page).locator('textarea').focus()
    await page.keyboard.press('Tab')
    expect(await page.locator('dialog[open]').count()).toBe(0)
    // Which control comes next depends on the browser's tab settings.
    expect(
      await page.evaluate(() => document.activeElement?.tagName !== 'TEXTAREA'),
    ).toBe(true)
    await page.locator('textarea').focus()
    await page.keyboard.type('a')
    await page.locator('dialog[data-login-prompt-for=card]').waitFor()
  })
})
test('F48-AC33: Given a reader in fullscreen, when the last page is shown then the card waits until fullscreen ends', async () => {
  await withViewer(false, async (page) => {
    await page.evaluate(() =>
      document
        .querySelector('iframe#deck')
        ?.setAttribute('data-pseudo-fullscreen', ''),
    )
    await report(page, 3, 3)
    await page.waitForTimeout(1300)
    expect(await dialog(page).isVisible()).toBe(false)
    expect(
      await page.locator('.viewer').getAttribute('data-end-card-open'),
    ).toBe(null)
    await page.evaluate(() =>
      document
        .querySelector('iframe#deck')
        ?.removeAttribute('data-pseudo-fullscreen'),
    )
    await dialog(page).waitFor({ timeout: 3000 })
  })
})
test('F48-AC33: Given a reader in the reading fullscreen of a phone, when the last page is shown then the card opens on exit and closes on re-entry', async () => {
  await withViewer(false, async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install()
    const viewer = page.locator('.viewer')
    const deck = page.locator('.stage > iframe#deck')
    const filter = () => deck.evaluate((el) => getComputedStyle(el).filter)
    const enterFullscreen = () =>
      page.evaluate(() =>
        document.documentElement.classList.add('reading-fullscreen'),
      )
    const expectCardClosed = async () => {
      await dialog(page).waitFor({ state: 'hidden' })
      expect(await viewer.getAttribute('data-end-card-open')).toBeNull()
      await expect.poll(filter).toBe('none')
    }

    await enterFullscreen()
    await report(page, 3, 3)
    await page.clock.runFor(1300)
    await expectCardClosed()

    await page.evaluate(() =>
      document.documentElement.classList.remove('reading-fullscreen'),
    )
    await dialog(page).waitFor({ timeout: 3000 })
    await expect.poll(filter).toContain('blur(')

    await enterFullscreen()
    await expectCardClosed()
  })
})
test('F48-AC37, F48-AC125: Given a wide but short window, when the card appears then it takes the whole screen like the narrow layout', async () => {
  await withViewer(false, async (page) => {
    // A phone held sideways, and a window that is short alone.
    for (const [width, height] of [
      [1024, 560],
      [844, 390],
    ] as const) {
      await page.setViewportSize({ width, height })
      if (width === 1024) await report(page, 3, 3)
      await dialog(page).waitFor()
      expect(
        await dialog(page).evaluate((el) => getComputedStyle(el).position),
        `${width}px`,
      ).toBe('fixed')
    }
    await dialog(page).locator('.end-close').scrollIntoViewIfNeeded()
    expect(await dialog(page).locator('.end-close').isVisible()).toBe(true)
  })
})

test('F48-AC33: Given a browser without the Fullscreen API, when the last page is shown then the card opens', async () => {
  await withViewer(false, async (page) => {
    await page.addInitScript(() =>
      Object.defineProperty(document, 'fullscreenElement', {
        get: () => undefined,
      }),
    )
    await page.reload()
    await report(page, 3, 3)
    await dialog(page).waitFor({ timeout: 3000 })
  })
})

test('F48-AC33: Given a handwritten deck with a nested section, when the reader opens the third page then the card appears after one second', async () => {
  const deck = `<!doctype html><script>${pageScript(TEST_ORIGIN)}</script>
    <main>
      <section>First</section>
      <section hidden>Second</section>
      <section hidden>Third<section>Details</section></section>
    </main>
    <a href="#3">Last page</a>
    <script>
      addEventListener('hashchange', () => {
        document.querySelectorAll('main > section').forEach((section, index) => {
          section.hidden = index + 1 !== Number(location.hash.slice(1))
        })
      })
    </script>`
  await withViewer(
    false,
    async (page) => {
      await page.locator('iframe[data-viewer-page-listening]').waitFor()
      await page.frameLocator('#deck').getByText('Last page').click()
      await page.waitForURL('**/@owner/talk/3')
      expect(await dialog(page).isVisible()).toBe(false)
      await dialog(page).waitFor({ timeout: 3000 })
    },
    deck,
  )
})
async function expectCloseBelow(paper: Locator, close: Locator) {
  const box = (await paper.boundingBox())!
  const button = (await close.boundingBox())!
  expect(button.y).toBeGreaterThanOrEqual(box.y + box.height)
  expect(
    Math.abs(button.x + button.width / 2 - box.x - box.width / 2),
  ).toBeLessThanOrEqual(2)
}

test('F48-AC38, F03-AC216: Given the end card, a drag from the memo keeps it open and a surface press closes it', async () => {
  await withViewer(true, async (page) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await report(page, 2, 2)
    const card = dialog(page)
    const memo = card.locator('textarea')
    await memo.waitFor()
    await expectCloseBelow(
      card.locator('.end-note'),
      card.locator('.end-close'),
    )
    const box = (await card.boundingBox())!
    await memo.hover()
    await page.mouse.down()
    await page.mouse.move(box.x + 8, box.y + 8, { steps: 4 })
    await page.mouse.up()
    expect(await card.isVisible()).toBe(true)
    await page.mouse.click(box.x + 8, box.y + 8)
    await card.waitFor({ state: 'hidden' })
  })
})

test('F48-AC139, F03-AC263: Given the end card on screen, when the sticky button is pressed then no sheet comes out and the end card memo takes focus, and the menus beside the slides open over the card', async () => {
  await withViewer(true, async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await report(page, 2, 2)
    await dialog(page).locator('textarea').waitFor()
    await page.locator('.sticky-trigger').click()
    expect(await page.locator('.note-sheet').isVisible()).toBe(false)
    expect(
      await page.evaluate(
        () => document.activeElement?.matches('.end-card textarea') ?? false,
      ),
    ).toBe(true)
    for (const menu of ['.share-menu', '.more-menu']) {
      await page.locator(`${menu} > summary`).click()
      // The first and the last thing in it can be pressed.
      const items = page.locator(
        `${menu} .menu-items > :is(a, button, .mute-item):visible`,
      )
      await items.first().click({ trial: true })
      await items.last().click({ trial: true })
    }
  })
})
test.each([
  [1600, 844],
  [961, 601],
  [390, 844],
])(
  'F48-AC125: Given a window of %ix%i, when the end card shows a kept memo, then one writes on all of the sheet, and what is said stands at its lower right',
  async (width, height) => {
    await withViewer(true, async (page) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await report(page, 2, 2)
      const sheet = dialog(page).locator('.end-note')
      const memo = sheet.locator('textarea')
      // Not what a window before this one may have left there.
      await memo.fill(String(width).padEnd(271, 'あ'))
      const said = sheet.getByRole('status').filter({ hasText: /\S/ })
      await said.waitFor()
      const [paper, field, words, count] = await Promise.all(
        [sheet, memo, said, sheet.getByText('271/300')].map(
          async (part) => (await part.boundingBox())!,
        ),
      )
      expect(paper.width).toBeCloseTo(Math.min(width - 32, 560), 1)
      expect(field.width).toBeCloseTo(paper.width, 1)
      const fold = await sheet.evaluate((el) =>
        parseFloat(getComputedStyle(el).getPropertyValue('--fold')),
      )
      expect(count.x - words.x - words.width).toBeCloseTo(10, 1)
      expect(count.x + count.width).toBeLessThanOrEqual(
        paper.x + paper.width - fold,
      )
      expect(count.x + count.width).toBeGreaterThan(paper.x + paper.width - 40)
      expect(words.y).toBeGreaterThanOrEqual(field.y + field.height)
      expect(words.y + words.height).toBeLessThan(paper.y + paper.height)
      await memo.fill('')
      await memo.blur()
      await expect
        .poll(() => page.locator('.viewer').getAttribute('data-sticky-pages'))
        .toBeNull()
    })
  },
)

test('F48-AC139: Given the sheet brought out within a second of the last page, when the second passes then the end card waits, and appears once the note is stuck', async () => {
  await withViewer(true, async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await report(page, 2, 2)
    await page.locator('.sticky-trigger').click()
    const memo = page.locator('.note-sheet textarea')
    await memo.fill('first')
    await page.waitForTimeout(1500)
    expect(await dialog(page).isHidden()).toBe(true)
    await memo.press('Enter')
    await memo.waitFor({ state: 'hidden' })
    await dialog(page).locator('textarea').waitFor()
    await expect
      .poll(() => dialog(page).locator('textarea').inputValue())
      .toBe('first')
  })
})
