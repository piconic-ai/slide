import type { Page } from 'playwright'

/**
 * Waits for the component to handle input because hydration leaves no visible sign in the DOM.
 * Call only with JavaScript enabled. After a router move, first use page.waitForURL
 * because the router changes the address only after the new page's modules have loaded.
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
