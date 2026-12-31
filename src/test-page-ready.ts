import type { Locator, Page } from 'playwright'
import { expect } from 'vitest'
import { FIRST_PICTURE } from './share/slides-first'

/**
 * Settles once the components of the page now shown have started, so they
 * handle clicks and input from here on. Hydration may leave no change in the
 * DOM to wait on, and a page's heading shows before its components start.
 * After a page load, component modules have run by `DOMContentLoaded`. After
 * a move through the router, they start before the router removes
 * `data-bf-navigating` from the document, which it sets when the move begins.
 * Call it once the new page shows (its heading, say), so the load state read
 * is the new page's and not the one the click left.
 */
export async function pageReady(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded')
  await page
    .locator('html:not([data-bf-navigating])')
    .waitFor({ state: 'attached' })
}

/**
 * Settles once every stylesheet the document links has loaded, so a
 * measurement sees the styled page. After a click or a form submission loads
 * a new document, its elements can be visible before the external stylesheet
 * applies, and a box measured then is the unstyled one (#1105). The page is
 * asked from here again and again, as it cannot wait by itself in a browser
 * without scripts, where `waitForFunction` looks only once.
 */
export async function stylesApplied(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLLinkElement>(
              'link[rel~="stylesheet"]',
            ),
          ].every((link) => link.sheet !== null),
        ),
      { timeout: 20_000 },
    )
    .toBe(true)
}

/**
 * Settles once the text of the page stands in its own faces. A face is asked for
 * when text in it is first drawn.
 */
export async function facesLoaded(page: Page): Promise<void> {
  await stylesApplied(page)
  await page.evaluate(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    await document.fonts.ready
  })
}

/**
 * Brings an element into view and lets the scroll settle, so the next press
 * lands on it. Slides run in a frame of another origin, and right after a
 * scroll the browser still sends a press to where that frame was drawn last:
 * the frame takes it, and the page sees nothing.
 */
export async function scrolledTo(target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded()
  await target.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  )
}

type Point = Readonly<{ x: number; y: number }>
/** Something that is done over the slides and does nothing to them, and the event they get. */
type Probe = Readonly<{ type: string; send: (at: Point) => Promise<unknown> }>

/**
 * Settles once a press over some slides reaches them. They run in a frame of another
 * origin, and for a moment the browser gives a press there to the page around them:
 * nobody hears of it, and neither does Playwright say so (#1083). That is so until it has
 * drawn the slides and the pages around them, when the picture that stood over them goes
 * (F03-AC290), and for about 0.1 s after they have gone to another page. So it is tried
 * until they hear: that a frame or two is drawn is not enough on a busy machine.
 */
export async function slidesHear(
  slides: Locator,
  probe: Probe = {
    type: 'mousemove',
    send: ({ x, y }) => slides.page().mouse.move(x, y),
  },
): Promise<void> {
  const root = slides.page().locator(`html:not([${FIRST_PICTURE}])`)
  await root.waitFor({ state: 'attached' })
  const element = await slides.elementHandle()
  const frame = await element?.contentFrame()
  if (!frame) throw new Error('No slides in this frame')
  const heard = await frame.evaluateHandle((type) => {
    const told = { isHeard: false }
    addEventListener(type, () => (told.isHeard = true), {
      capture: true,
      once: true,
      passive: true,
    })
    return told
  }, probe.type)
  let sent = 0
  await expect
    .poll(
      async () => {
        const box = await slides.boundingBox()
        if (!box) return false
        // A mouse that stays where it is says nothing.
        const x = box.x + box.width / 2 + (sent++ % 2)
        await probe.send({ x, y: box.y + box.height / 2 })
        return heard.evaluate(({ isHeard }) => isHeard)
      },
      { timeout: 20_000 },
    )
    .toBe(true)
  await heard.dispose()
}
