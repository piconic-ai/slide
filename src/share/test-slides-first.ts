import type { Page } from 'playwright'

/**
 * For a test of how words are drawn from the first picture on. They come with the page
 * also where the screen is not wide, as if its reader had read on already (F03-AC285).
 * To be run in the page before its own scripts.
 */
export function wordsAtOnce() {
  if (window !== top) return
  const mark = 'data-slides-first'
  const gone = () => document.documentElement.removeAttribute(mark)
  new MutationObserver(gone).observe(document, {
    subtree: true,
    attributeFilter: [mark],
  })
}

/** Reads on, for what is under the title to come and be pressed (F03-AC285). */
export async function readOn(page: Page) {
  await page.evaluate(() => scrollTo({ top: 40, behavior: 'instant' }))
  await page.waitForFunction(
    () => !document.documentElement.hasAttribute('data-slides-first'),
  )
}
