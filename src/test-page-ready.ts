import type { Locator, Page } from 'playwright'
import { expect } from 'vitest'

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
 * Settles once the text of the page stands in its own faces. The sheet of the
 * characters that only names have is linked for print, until the page's script
 * hands it to the screen (src/site/name-faces.tsx), and a face is asked for when
 * text in it is first drawn.
 */
export async function facesLoaded(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    [
      ...document.querySelectorAll<HTMLLinkElement>('link[data-name-faces]'),
    ].every((link) => link.media !== 'print' && link.sheet !== null),
  )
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
