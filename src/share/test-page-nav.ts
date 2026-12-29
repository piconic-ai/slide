import type { Page } from 'playwright'

/**
 * Which page the row under the slides tells who hears it: "3/24", or "3" where nobody
 * knows how many there are.
 */
export const pageTold = (page: Page) =>
  page.locator('.viewer-page-controls').evaluate((row) => {
    const bar = row.querySelector('[role="slider"]:not([hidden])')
    if (bar)
      return `${bar.getAttribute('aria-valuenow')}/${bar.getAttribute('aria-valuemax')}`
    const words = row.querySelector('.visually-hidden')?.textContent
    return /[0-9]+/.exec(words ?? '')?.[0] ?? ''
  })
