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

/** Takes the mark of the opening off a page of slides before anything of it is drawn. */
function withoutOpening() {
  if (window !== top) return
  const mark = 'data-opening'
  const gone = () => document.documentElement.removeAttribute(mark)
  new MutationObserver(gone).observe(document, {
    subtree: true,
    attributeFilter: [mark],
  })
}

/**
 * A page of slides has only some of its parts for its first moments, and a press on what
 * is not there yet does nothing (F03-AC286, F03-AC288). Tests measure and press at once,
 * so their pages are there as a whole. Only what is about the opening asks for it.
 */
export function leaveOpeningOut(browser: Browser) {
  const newContext = browser.newContext.bind(browser)
  // `browser.newPage` goes this way too.
  browser.newContext = async (options) => {
    const context = await newContext(options)
    await context.addInitScript(withoutOpening)
    return context
  }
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
export async function openTestBrowser(
  engine: BrowserType = engineOfRun(),
  {
    withOpening = false,
    chromiumArgs,
  }: { withOpening?: boolean; chromiumArgs?: string[] } = {},
) {
  const args = engine.name() === 'chromium' ? chromiumArgs : undefined
  const browser = forgetRequestsOnClose(
    await (args ? engine.launch({ args }) : launchOrConnect(engine)),
  )
  return withOpening ? browser : leaveOpeningOut(browser)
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
