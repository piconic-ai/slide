import type { Page } from 'playwright'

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
