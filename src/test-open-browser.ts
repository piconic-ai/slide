import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserType,
  type Page,
} from 'playwright'
import { inject } from 'vitest'

const CONNECT_MS = 20_000

/**
 * A request that a test answers may still be on its way when its page closes.
 * No one is left to read the answer, and the platform that makes it may be gone
 * before it is done, so what goes wrong with it from then on is no error of the
 * test. Playwright forgives the handlers that were taken off this way.
 */
function forgetRequestsOnClose(browser: Browser) {
  const forget = (routed: Page | BrowserContext) =>
    // It holds at once. Only the message to the closed page fails.
    void routed.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {})
  browser.on('context', (context) => {
    context.on('close', forget)
    context.on('page', (page) => page.on('close', forget))
  })
  return browser
}

/** The engine that `BROWSER` names for this run. */
function engineOfRun(): BrowserType {
  const name = process.env.BROWSER ?? 'chromium'
  const engine = [chromium, firefox, webkit].find((one) => one.name() === name)
  if (!engine) throw new Error(`Unknown BROWSER: ${name}`)
  return engine
}

/** Closing a connected browser releases only this suite's contexts and connection. */
export async function openTestBrowser(engine: BrowserType = engineOfRun()) {
  return forgetRequestsOnClose(await launchOrConnect(engine))
}

async function launchOrConnect(engine: BrowserType) {
  const control = inject('slideBrowserControl')
  if (!control || engine.name() !== 'chromium') return engine.launch()
  // Neither call has a time limit of its own, so a stuck shared browser would
  // leave the suite waiting; they fail instead, in time for the hook's limit.
  const response = await fetch(control, {
    method: 'POST',
    signal: AbortSignal.timeout(CONNECT_MS),
  })
  const endpoint = await response.text()
  if (!response.ok) throw new Error(endpoint)
  return engine.connect(endpoint, { timeout: CONNECT_MS })
}
