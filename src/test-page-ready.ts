import type { Page } from 'playwright'

/**
 * Settles once the named component's client module has run in the page, so
 * the component handles clicks and input from here on. Hydration may leave no
 * change in the DOM to wait on. Call only with JavaScript enabled. After a move
 * through the router, wait for the new address first (`page.waitForURL`): the
 * router changes it only after the new page's modules have loaded.
 */
export async function componentStarted(
  page: Page,
  name: string,
): Promise<void> {
  const script = page.locator(
    `script[type="module"][src*="/components/assets/components/${name}.tsx-"]`,
  )
  try {
    await script.waitFor({ state: 'attached' })
  } catch (cause) {
    throw new Error(`Could not find the module script for ${name}`, { cause })
  }
  const src = await script.getAttribute('src')
  if (!src) throw new Error(`Missing module src for ${name}`)
  await page.evaluate(`import(${JSON.stringify(src)}).then(() => {})`)
}
