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
  'F48-AC33/88/37: Given a single page and a window of %ix%i, when the card appears then all of it stands on the slides, or where they are too small on the whole screen, and the close control can be reached',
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
test('F48-AC66: Given an empty card, when the reader picks a color, types and clears, then the API has one note with the same id', async () => {
  await withViewer(true, async (page) => {
    const list = () =>
      page.evaluate(async () => {
        const response = await fetch('/api/sticky-notes/owner/talk')
        if (!response.ok) throw new Error(String(response.status))
        const result = (await response.json()) as {
          notes: { id: string; note: string; color: string; page: number }[]
        }
        return result.notes
      })
    await report(page, 2, 2)
    const card = dialog(page)
    // The memo stays disabled until the reader's existing note has loaded.
    await card.locator('textarea:not([disabled])').waitFor()
    const actions = card.locator('.note-actions-trigger')
    await actions.click()
    const menu = card.getByRole('menu')
    expect(await menu.getByRole('radio').count()).toBe(5)
    expect(await menu.getByRole('menuitem').count()).toBe(0)
    await page.keyboard.press('ArrowLeft')
    expect(await menu.locator(':focus').getAttribute('value')).toBe('navy')
    await page.keyboard.press('Escape')
    expect(await actions.getAttribute('aria-expanded')).toBe('false')
    expect(await actions.evaluate((el) => el === document.activeElement)).toBe(
      true,
    )
    await actions.click()
    await card.locator('input[value=red]').click()
    await page.waitForTimeout(800)
    expect(await list()).toEqual([])
    await card.locator('textarea').fill('first')
    await expect
      .poll(list)
      .toMatchObject([{ note: 'first', color: 'red', page: 2 }])
    const [first] = await list()
    await card.locator('.note-actions-trigger').click()
    await card.locator('input[value=navy]').click()
    await expect
      .poll(list)
      .toMatchObject([{ id: first.id, color: 'navy', note: 'first' }])
    if (browser.browserType().name() === 'chromium') {
      await page
        .context()
        .grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: TEST_ORIGIN,
        })
      await card.locator('textarea').fill('latest draft')
      await actions.click()
      await menu
        .getByRole('menuitem', { name: /テキストをコピー|Copy text/ })
        .click()
      const japanese =
        (await page.locator('html').getAttribute('lang')) === 'ja'
      await expect
        .poll(() => card.getByRole('status').textContent())
        .toBe(japanese ? 'コピーしました' : 'Copied')
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        'latest draft\n— ' +
          (japanese ? 'Talk 2 ページ ' : 'Talk, page 2 ') +
          TEST_ORIGIN +
          '/@owner/talk/2',
      )
    }
    await card.locator('textarea').fill('')
    await card.locator('.end-close').click()
    await expect.poll(list).toMatchObject([{ id: first.id, note: '', page: 2 }])
  })
})
test('F48-AC42: Given a visitor on the last page, when they press into the memo then the login prompt returns to a card that opens immediately', async () => {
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

test.each(['mouse', 'Space', 'Enter'])(
  'F48-AC42/76: Given a visitor on the last page, when they press a menu color with %s then the menu closes and the card login prompt opens',
  async (input) => {
    await withViewer(false, async (page) => {
      await report(page, 3, 3)
      const actions = dialog(page).locator('.note-actions-trigger')
      await actions.click()
      const swatch = dialog(page).getByRole('menu').locator('input[value=red]')
      if (input === 'mouse') await swatch.click()
      else await swatch.press(input)

      const link = page.locator('dialog[open][data-login-prompt-for=card] a')
      await link.waitFor()
      const href = await link.getAttribute('href')
      expect(new URL(href!, TEST_ORIGIN).searchParams.get('to')).toBe(
        '/@owner/talk/3?sticky=card',
      )
      expect(await actions.getAttribute('aria-expanded')).toBe('false')
    })
  },
)

test('F48-AC42: Given a visitor on the card, when they tab through the memo then no login prompt opens and the next control is reached', async () => {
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
test('F48-AC88/37: Given a wide but short window, when the card appears then it takes the whole screen like the narrow layout', async () => {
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

test('F48-AC43, F03-AC216: Given the end card, a drag from the memo keeps it open and a surface press closes it', async () => {
  await withViewer(true, async (page) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await report(page, 2, 2)
    const card = dialog(page)
    const memo = card.locator('textarea:not([disabled])')
    await memo.waitFor()
    expect(await card.locator('.end-page').count()).toBe(0)
    await expectCloseBelow(
      card.locator('.note-card'),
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

test('F48-AC43, F03-AC263: Given the end card on screen, when the sticky button is pressed then no second card opens and the end card memo takes focus, and the menus beside the slides open over the card', async () => {
  await withViewer(true, async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await report(page, 2, 2)
    await dialog(page).locator('textarea:not([disabled])').waitFor()
    await page.locator('.sticky-trigger').click()
    expect(
      await page
        .locator('dialog.sticky-dialog')
        .evaluate((d: HTMLDialogElement) => d.open),
    ).toBe(false)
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
test('F48-AC43, F03-AC216: Given a wide viewer, when the sticky card opens then it sits over the middle of the slide and a press outside closes it', async () => {
  await withViewer(true, async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await report(page, 1, 2)
    const card = page.locator('dialog.sticky-dialog')
    await page.locator('.sticky-trigger').click()
    await card.locator('textarea:not([disabled])').waitFor()
    const stage = (await page.locator('.stage').boundingBox())!
    const box = (await card.boundingBox())!
    expect(
      Math.abs(box.x + box.width / 2 - (stage.x + stage.width / 2)),
    ).toBeLessThan(2)
    expect(
      Math.abs(box.y + box.height / 2 - (stage.y + stage.height / 2)),
    ).toBeLessThan(2)
    const paper = card.locator('.note-card')
    await expectCloseBelow(paper, card.locator('.sticky-close'))
    expect(await card.locator('.sticky-page').count()).toBe(0)
    expect(
      await page
        .getByRole('dialog', {
          name: /^(1 ページに付箋を貼る|Stick a note on page 1)$/,
        })
        .isVisible(),
    ).toBe(true)
    await paper.click({ position: { x: 12, y: 12 } })
    expect(await card.evaluate((d: HTMLDialogElement) => d.open)).toBe(true)
    // Selecting the memo by dragging out onto the backdrop keeps the card.
    await card.locator('textarea').fill('a memo to select')
    await page.mouse.move(box.x + 40, box.y + 60)
    await page.mouse.down()
    await page.mouse.move(8, 792, { steps: 4 })
    await page.mouse.up()
    expect(await card.evaluate((d: HTMLDialogElement) => d.open)).toBe(true)
    await page.mouse.click(8, 792)
    await expect
      .poll(() => card.evaluate((d: HTMLDialogElement) => d.open))
      .toBe(false)
  })
})
test.each([1280, 390])(
  'F48-AC71/AC43: Given width %i, when the end card and the page note dialog each show a saved memo, then their note cards lay out and look the same',
  async (width) => {
    await withViewer(true, async (page) => {
      await page.setViewportSize({ width, height: 844 })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const measure = (card: string, close: string) =>
        page.evaluate(
          ([card, close]) => {
            const root = document.querySelector(card)!
            const box = root.getBoundingClientRect()
            const parts = {
              card: root,
              textarea: root.querySelector('textarea'),
              actions: root.querySelector('.note-actions-trigger'),
              status: root.querySelector('[role=status]'),
              close: document.querySelector(close),
            }
            return Object.fromEntries(
              Object.entries(parts).map(([name, el]) => {
                const r = el!.getBoundingClientRect()
                const cs = getComputedStyle(el!)
                return [
                  name,
                  {
                    x: Math.round(r.left - box.left),
                    y: Math.round(r.top - box.top),
                    w: Math.round(r.width),
                    h: Math.round(r.height),
                    font: cs.font,
                    color: cs.color,
                    border: cs.borderTopWidth + ' ' + cs.borderRadius,
                    padding: cs.padding,
                  },
                ]
              }),
            )
          },
          [card, close],
        )
      await report(page, 2, 2)
      const end = dialog(page)
      await end.locator('textarea:not([disabled])').fill('same ' + width)
      await end.locator('[role=status]', { hasText: /\S/ }).waitFor()
      await end.evaluate((el) => {
        el.style.color = 'rgb(1, 2, 3)'
        el.style.setProperty('--primary-foreground', 'rgb(4, 5, 6)')
      })
      expect(
        await end
          .locator('.end-close')
          .evaluate((el) => getComputedStyle(el).color),
      ).toBe('rgb(4, 5, 6)')
      await end.evaluate((el) => {
        el.style.removeProperty('color')
        el.style.removeProperty('--primary-foreground')
      })
      const fromEnd = await measure('.end-card .note-card', '.end-close')
      const endAt = (await page.locator('.end-card .note-card').boundingBox())!
      // F48-AC88: no ruled lines; the card is as wide as the list's note (880px
      // at most) and its memo uses the card's width (less padding and border),
      // not the page textarea's 28em cap, so its scrollbar is at the right edge.
      const look = await page
        .locator('.end-card .note-card')
        .evaluate((card) => {
          const memo = card.querySelector('textarea')!
          return {
            ruled: getComputedStyle(memo).backgroundImage,
            memo: memo.getBoundingClientRect().width,
            card: card.getBoundingClientRect().width,
          }
        })
      expect(look.ruled).toBe('none')
      expect(look.memo).toBeGreaterThanOrEqual(look.card - 34)
      if (width >= 1000) expect(look.card).toBe(880)
      else expect(look.card).toBeLessThan(420)
      // The status sits beside the actions button at the right edge.
      const statusRight = fromEnd.status.x + fromEnd.status.w
      expect(fromEnd.actions.x - statusRight).toBe(8)
      const actionsRight = fromEnd.actions.x + fromEnd.actions.w
      expect(actionsRight).toBeGreaterThanOrEqual(fromEnd.card.w - 19)
      expect(actionsRight).toBeLessThanOrEqual(fromEnd.card.w - 15)
      await end.locator('.end-close').click()
      await report(page, 1, 2)
      await page.locator('.sticky-trigger').click()
      const note = page.locator('dialog.sticky-dialog')
      await note.locator('textarea:not([disabled])').fill('same ' + width)
      await note.locator('[role=status]', { hasText: /\S/ }).waitFor()
      const fromNote = await measure(
        'dialog.sticky-dialog .note-card',
        '.sticky-close',
      )
      expect(fromNote).toEqual(fromEnd)
      // On a narrow screen both cards also sit at the same place on screen,
      // near the bottom where a thumb reaches the memo.
      if (width < 761) {
        const noteAt = (await page
          .locator('dialog.sticky-dialog .note-card')
          .boundingBox())!
        const round = (b: {
          x: number
          y: number
          width: number
          height: number
        }) => [b.x, b.y, b.width, b.height].map(Math.round)
        expect(round(noteAt)).toEqual(round(endAt))
      }
    })
  },
)

test('F48-AC43: Given the sticky card opened within a second of the last page, when the second passes then the end card waits, and appears after the sticky card closes', async () => {
  await withViewer(true, async (page) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await report(page, 2, 2)
    await page.locator('.sticky-trigger').click()
    const sticky = page.locator('dialog.sticky-dialog')
    await sticky.locator('textarea:not([disabled])').fill('first')
    await page.waitForTimeout(1500)
    expect(await dialog(page).isHidden()).toBe(true)
    expect(await sticky.evaluate((d: HTMLDialogElement) => d.open)).toBe(true)
    await sticky.locator('.sticky-close').click()
    await dialog(page).locator('textarea:not([disabled])').waitFor()
    await expect
      .poll(() => dialog(page).locator('textarea').inputValue())
      .toBe('first')
  })
})

test.each([
  [961, 700],
  [390, 844],
  [320, 568],
])(
  'F48-AC76: at %ix%i both viewer menus fit and Escape restores the card',
  async (width, height) => {
    await withViewer(true, async (page) => {
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      async function checkMenu(root: Locator) {
        await root.locator('textarea:not([disabled])').fill('menu ' + width)
        await root.locator('[role=status]', { hasText: /\S/ }).waitFor()
        const card = root.locator('.note-card')
        const resting = (await card.boundingBox())!
        const trigger = root.locator('.note-actions-trigger')
        const button = (await trigger.boundingBox())!
        await trigger.click()
        const menu = root.getByRole('menu')
        await menu.waitFor()
        const box = (await menu.boundingBox())!
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
        expect(box.y).toBeGreaterThanOrEqual(0)
        // The card may stand on the slides, which end above the window's edge.
        const room = await root.evaluate((element) =>
          element.matches('.end-card')
            ? Math.min(innerHeight, element.getBoundingClientRect().bottom)
            : innerHeight,
        )
        expect(box.y + box.height).toBeLessThanOrEqual(room)
        const top = (await card.boundingBox())!.y
        expect(top).toBeGreaterThanOrEqual(0)
        // With 8px free under the menu, unless the card had to be scrolled.
        const needed = Math.max(
          0,
          button.y + button.height + box.height + 8 - room,
        )
        if (room === height) expect(resting.y - top).toBeCloseTo(needed, 0)
        else expect(resting.y - top).toBeGreaterThan(needed - 9)
        await page.keyboard.press('Escape')
        await menu.waitFor({ state: 'hidden' })
        expect((await card.boundingBox())!.y).toBe(resting.y)
      }
      await report(page, 1, 2)
      await page.locator('.sticky-trigger').click()
      const note = page.locator('dialog.sticky-dialog')
      await checkMenu(note)
      await note.locator('.sticky-close').click()
      await report(page, 2, 2)
      await checkMenu(dialog(page))
    })
  },
)

test('F48-AC74: Given a slow sticky save, when the dialog closes then the end card waits and edits the saved note', async () => {
  await withViewer(true, async (page) => {
    await page.clock.install()
    await report(page, 74, 74)
    await page.locator('.sticky-trigger').click()
    const sticky = page.locator('dialog.sticky-dialog')
    await sticky.locator('textarea:not([disabled])').waitFor()
    const release = Promise.withResolvers<void>()
    const received = Promise.withResolvers<void>()
    const endpoint = '/api/sticky-notes/owner/talk'
    const events: string[] = []
    await page.route('**' + endpoint, async (route) => {
      if (route.request().method() === 'POST') {
        received.resolve()
        await release.promise
      } else if (route.request().method() === 'GET') events.push('list')
      await route.fallback()
    })
    const saved = page
      .waitForResponse(
        (response) =>
          response.url().endsWith(endpoint) &&
          response.request().method() === 'POST',
      )
      .then(async (response) => {
        events.push('saved')
        return (await response.json()).note.id as string
      })
    try {
      await sticky.locator('.note-actions-trigger').click()
      await sticky.locator('input[value=red]').click()
      await sticky.locator('textarea').fill('first')
      await page.clock.runFor(1100)
      await received.promise
      await sticky.locator('.sticky-close').click()
      await page.clock.runFor(1100)
      expect(await dialog(page).isHidden()).toBe(true)
      expect(events).toEqual([])
    } finally {
      release.resolve()
    }
    const id = await saved
    const card = dialog(page)
    const memo = card.locator('textarea:not([disabled])')
    await memo.waitFor()
    expect(await memo.inputValue()).toBe('first')
    expect(events[0]).toBe('saved')
    expect(events).toContain('list')
    await card.locator('.note-actions-trigger').click()
    expect(await card.locator('input[value=red]').isChecked()).toBe(true)
    await page.keyboard.press('Escape')
    const updated = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/sticky-notes/' + id) &&
        response.request().method() === 'PATCH',
    )
    await memo.fill('first and more')
    await page.clock.runFor(700)
    expect((await updated).ok()).toBe(true)
  })
})
