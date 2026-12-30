import type { Page } from 'playwright'
import { expect, test } from 'vitest'
import { TEST_ORIGIN } from '../publication/test-support'
import { pageReady, stylesApplied } from '../test-page-ready'
import { realTools, revealShown, WORDS, wordsShown } from './test-real-tools'

const { withPage } = await realTools([
  'suraido',
  'revealjs',
  'marp',
  'peitho',
  'slidev',
])

test('F49-AC20: Given a real reveal.js deck in vertical reading on a phone, When the reader swipes up from the center of the second frame, Then the reading pages scroll down', async () => {
  await withPage(
    async (page) => {
      await page.goto(TEST_ORIGIN + '/@owner/revealjs')
      await pageReady(page)
      await stylesApplied(page)
      await page.getByRole('button', { name: '縦読み' }).tap()
      const pages = page.locator('.reading-pages')
      const second = pages.locator('.reading-frame').nth(1)
      await expect
        .poll(() => revealShown(second.contentFrame()))
        .toContain('bravo')
      const { x, y } = await second.evaluate((frame) => {
        const rect = frame.getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })
      const scrollTop = () => pages.evaluate((el) => el.scrollTop)
      const before = await scrollTop()
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x, y }],
      })
      for (const distance of [30, 60, 90, 120]) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: y - distance }],
        })
      }
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
      await expect.poll(scrollTop).toBeGreaterThan(before)
    },
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  )
}, 60000)

test.each(['suraido', 'revealjs', 'marp'])(
  'F49-AC16: Given the real output of %s on a phone, When the reader opens vertical reading, Then it stacks one frame per page in order and each frame shows its own page',
  async (slug) => {
    await withPage(async (page) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(TEST_ORIGIN + '/@owner/' + slug)
      await pageReady(page)
      await stylesApplied(page)
      await page.getByRole('button', { name: '縦読み' }).click()
      const frames = page.locator('.reading-pages iframe')
      await expect.poll(() => frames.count()).toBe(WORDS.length)
      for (const [index, word] of WORDS.entries()) {
        const frame = frames.nth(index)
        expect(new URL((await frame.getAttribute('src'))!).hash).toBe(
          '#' + (index + 1),
        )
        await frame.scrollIntoViewIfNeeded()
        expect(
          await frame.evaluate((el: HTMLIFrameElement) => [
            el.offsetWidth,
            el.offsetHeight,
          ]),
        ).toEqual([1280, 720])
        await expect
          .poll(() =>
            frame.evaluate((el) =>
              Math.abs(
                el.getBoundingClientRect().width -
                  el.parentElement!.getBoundingClientRect().width,
              ),
            ),
          )
          .toBeLessThanOrEqual(2)
        const deck = frame.contentFrame()
        if (slug === 'revealjs')
          await expect.poll(() => revealShown(deck)).toContain(word)
        else if (slug === 'marp')
          await expect
            .poll(() =>
              deck.locator('.bespoke-marp-active section').innerText(),
            )
            .toContain(word)
        else await expect.poll(() => wordsShown(deck)).toEqual([word])
      }
    })
  },
  60000,
)

test('F49-AC16: Given the real output of reveal.js on a phone, When the reader opens vertical reading and does not scroll, Then every frame, also those below the screen, shows its own page', async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(TEST_ORIGIN + '/@owner/revealjs')
    await pageReady(page)
    await stylesApplied(page)
    await page.getByRole('button', { name: '縦読み' }).click()
    const frames = page.locator('.reading-pages iframe')
    await expect.poll(() => frames.count()).toBe(WORDS.length)
    await expect
      .poll(() =>
        frames.evaluateAll((elements) =>
          elements.some(
            (frame) => frame.getBoundingClientRect().top >= window.innerHeight,
          ),
        ),
      )
      .toBe(true)
    for (const [index, word] of WORDS.entries()) {
      const deck = frames.nth(index).contentFrame()
      await expect.poll(() => revealShown(deck)).toContain(word)
    }
  })
}, 60000)

async function waitForTwoAnimationFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
}

test('F49-AC37 F49-AC38 F49-AC39 F49-AC40: Given the real output of peitho, which reports no total, When the reader opens vertical reading on a phone, Then it stacks one frame per page up to the last page and no frame beyond it, and the scroll label is a bare number', async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto(TEST_ORIGIN + '/@owner/peitho')
    await pageReady(page)
    await stylesApplied(page)
    await page.getByRole('button', { name: '縦読み' }).click()
    const pages = page.locator('.reading-pages')
    const frames = pages.locator('iframe')
    await expect.poll(() => frames.count()).toBe(WORDS.length)
    const probe = page.locator('iframe.reading-probe')
    await probe.waitFor({ state: 'attached' })
    expect(await probe.getAttribute('aria-hidden')).toBe('true')
    expect(await probe.getAttribute('tabindex')).toBe('-1')
    expect(await probe.getAttribute('inert')).not.toBeNull()
    const probeFrame = await (await probe.elementHandle()).contentFrame()
    if (!probeFrame) throw new Error('Missing peitho probe frame')
    await probeFrame.waitForLoadState('load')
    await waitForTwoAnimationFrames(page)
    expect(await frames.count()).toBe(WORDS.length)
    expect(
      await frames.evaluateAll((elements: HTMLIFrameElement[]) =>
        elements.map((frame) => new URL(frame.src).hash),
      ),
    ).toEqual(WORDS.map((_, index) => '#' + (index + 1)))
    await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
    await pages.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const label = page.locator('.reading-page-number')
    await label.waitFor({ state: 'visible' })
    await expect.poll(() => label.textContent()).toBe(String(WORDS.length))
    expect(
      await page.locator('.reading-screen [style]:not(.reading-pages)').count(),
    ).toBe(0)
  })
}, 60000)

test("F49-AC19 F49-AC20 F49-AC21 F49-AC37 F49-AC38 F49-AC39: Given the real output of Slidev, which a frame script counts pages of, When the reader opens vertical reading on a phone and scrolls, Then it stacks one frame per page up to the last page and no frame beyond it, the page number shows for 1200ms and again at the next scroll, and the viewer's own page navigation is unchanged", async () => {
  await withPage(async (page) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') })
    await page.goto(TEST_ORIGIN + '/@owner/slidev')
    await pageReady(page)
    await stylesApplied(page)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['alpha'])
    await page.getByRole('button', { name: '次のページ', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/@owner/slidev/2')
    expect(
      await page.locator('.viewer').getAttribute('data-slide-total'),
    ).toBeNull()
    await page.getByRole('button', { name: '縦読み' }).click()
    const pages = page.locator('.reading-pages')
    const frames = pages.locator('iframe')
    await expect.poll(() => frames.count()).toBe(WORDS.length)
    const probe = page.locator('iframe.reading-probe')
    if ((await probe.count()) !== 0) {
      const [handle] = await probe.elementHandles()
      const probeFrame = await handle?.contentFrame()
      if (probeFrame) {
        try {
          await probeFrame.waitForURL((url) => url.origin !== 'null', {
            waitUntil: 'load',
          })
        } catch (error) {
          if (!probeFrame.isDetached()) throw error
        }
      }
    }
    await waitForTwoAnimationFrames(page)
    expect(await frames.count()).toBe(WORDS.length)
    expect(
      await frames.evaluateAll((elements: HTMLIFrameElement[]) =>
        elements.map((frame) => new URL(frame.src).hash),
      ),
    ).toEqual(WORDS.map((_, index) => '#' + (index + 1)))
    await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'))
    const label = page.locator('.reading-page-number')
    await pages
      .locator('.reading-page')
      .nth(1)
      .evaluate((box) => {
        const area = box.parentElement!
        area.scrollTop +=
          box.getBoundingClientRect().top - area.getBoundingClientRect().top
      })
    await expect.poll(() => label.textContent()).toBe('2/5')
    await pages.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await label.waitFor({ state: 'visible' })
    await expect.poll(() => label.textContent()).toBe('5/5')
    await page.clock.runFor(1199)
    expect(await label.isVisible()).toBe(true)
    expect(await label.textContent()).toBe('5/5')
    await page.clock.runFor(1)
    expect(await label.textContent()).toBe('')
    expect(await label.isHidden()).toBe(true)
    await pages.evaluate((el) => {
      el.scrollTop = 0
    })
    await label.waitFor({ state: 'visible' })
    await expect.poll(() => label.textContent()).toBe('1/5')
    expect(
      await page.locator('.viewer').getAttribute('data-slide-total'),
    ).toBeNull()
  })
}, 60000)

async function enterFullscreenDeck(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener('message', (event) => {
      if (
        window === window.top &&
        event.source ===
          document.querySelector<HTMLIFrameElement>('iframe#deck')
            ?.contentWindow &&
        event.data?.type === 'slide:page'
      ) {
        document.documentElement.dataset.deckReportedPage = 'true'
      }
      if (
        window !== window.top &&
        event.source === parent &&
        event.data?.type === 'slide:reading'
      ) {
        document.documentElement.dataset.observedReadingMode = event.data.mode
      }
    })
  })
  await page.goto(TEST_ORIGIN + '/@owner/suraido')
  await pageReady(page)
  await stylesApplied(page)
  await expect
    .poll(() => page.locator('html').getAttribute('data-deck-reported-page'))
    .toBe('true')
  const trigger = page.locator('.viewer-vertical-trigger')
  await trigger.click()
  await page.locator('.reading-header .reading-switch').click()
  return trigger
}

test('F49-AC52 F49-AC53 F49-AC54 F49-AC55 F49-AC56 F49-AC57 F49-AC58: Given a fullscreen suraido deck, When the reader uses the menu button, Then they can dismiss the menu, turn pages and switch views', async () => {
  await withPage(
    async (page) => {
      const trigger = await enterFullscreenDeck(page)
      const deck = page.frameLocator('iframe#deck')
      const mode = () =>
        deck.locator('html').getAttribute('data-observed-reading-mode')
      await expect.poll(mode).toBe('fullscreen')
      const screen = page.locator('.fullscreen-screen')
      const button = screen.locator('.fullscreen-menu-button')
      const menu = screen.getByRole('menu')
      const items = menu.getByRole('menuitem')
      const item = (name: string) =>
        menu.getByRole('menuitem', { name, exact: true })
      const turns = screen.locator('.fullscreen-turns')
      const menuState = () => screen.getAttribute('data-menu')
      const paging = () => screen.getAttribute('data-paging')
      const buttonFocused = () =>
        button.evaluate((el) => el === document.activeElement)
      const reading = page.locator('.reading-screen')
      const back = 'ビューアーに戻る'
      const vertical = '縦読み表示に切り替える'
      const show = 'ページングを表示する'

      expect(await screen.locator('.fullscreen-header').count()).toBe(0)
      await button.waitFor()
      const box = await button.boundingBox()
      expect(box).toEqual({ x: 390 - 4 - 44, y: 6, width: 44, height: 44 })
      expect(await button.getAttribute('aria-label')).toBe('メニュー')
      expect(await button.getAttribute('aria-haspopup')).toBe('menu')
      expect(await button.getAttribute('aria-expanded')).toBe('false')
      await expect.poll(menuState).toBe('closed')
      await expect.poll(paging).toBe('hidden')
      expect(await turns.isVisible()).toBe(false)

      await page.touchscreen.tap(195, 422)
      expect(await menuState()).toBe('closed')
      expect(await button.isVisible()).toBe(true)

      await button.tap()
      await expect.poll(menuState).toBe('open')
      await expect.poll(() => button.getAttribute('aria-expanded')).toBe('true')
      await menu.waitFor()
      expect(await items.allTextContents()).toEqual([back, vertical, show])
      for (const entry of await items.all())
        expect((await entry.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      await expect
        .poll(() =>
          items.first().evaluate((el) => el === document.activeElement),
        )
        .toBe(true)
      const menuBox = await menu.boundingBox()
      expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(390)

      await page.keyboard.press('Escape')
      await expect.poll(menuState).toBe('closed')
      await expect.poll(buttonFocused).toBe(true)
      await button.tap()
      await screen.locator('.fullscreen-backdrop').waitFor()
      await page.touchscreen.tap(60, 500)
      await expect.poll(menuState).toBe('closed')

      await button.tap()
      await item(show).tap()
      await expect.poll(paging).toBe('shown')
      await expect.poll(menuState).toBe('closed')
      await expect.poll(buttonFocused).toBe(true)
      await turns.waitFor()
      const turnsBox = await turns.boundingBox()
      expect(turnsBox!.x).toBeGreaterThanOrEqual(12)
      expect(844 - turnsBox!.y - turnsBox!.height).toBeGreaterThanOrEqual(12)
      expect(await turns.locator('.fullscreen-turn').count()).toBe(2)
      for (const name of ['前のページ', '次のページ']) {
        const target = await turns
          .getByRole('button', { name, exact: true })
          .boundingBox()
        expect(target?.width).toBeGreaterThanOrEqual(44)
        expect(target?.height).toBeGreaterThanOrEqual(44)
      }
      const [current] = await wordsShown(deck)
      const currentIndex = WORDS.indexOf(current)
      expect(currentIndex).toBeGreaterThanOrEqual(0)
      expect(currentIndex).toBeLessThan(WORDS.length - 1)
      await turns.getByRole('button', { name: '次のページ', exact: true }).tap()
      await expect
        .poll(() => wordsShown(deck))
        .toEqual([WORDS[currentIndex + 1]])
      await button.tap()
      expect(await items.nth(2).innerText()).toBe('ページングを隠す')
      await item('ページングを隠す').tap()
      await expect.poll(paging).toBe('hidden')
      await turns.waitFor({ state: 'hidden' })

      await page.setViewportSize({ width: 844, height: 390 })
      await expect
        .poll(() => button.boundingBox())
        .toEqual({ x: 844 - 4 - 44, y: 6, width: 44, height: 44 })
      await expect.poll(mode).toBe('fullscreen')
      await page.setViewportSize({ width: 390, height: 844 })

      await button.tap()
      await item(show).tap()
      await expect.poll(paging).toBe('shown')
      await button.tap()
      await item(vertical).tap()
      await reading.waitFor()
      await screen.waitFor({ state: 'hidden' })
      await reading.locator('.reading-header .reading-switch').tap()
      await screen.waitFor()
      await expect.poll(paging).toBe('hidden')
      await expect.poll(menuState).toBe('closed')
      await button.tap()
      await item(back).tap()
      await screen.waitFor({ state: 'hidden' })
      await reading.waitFor({ state: 'hidden' })
      await trigger.waitFor()
    },
    { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  )
}, 60000)
