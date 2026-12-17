import puppeteer from '@cloudflare/puppeteer'
import { contentBaseOf } from '../preview/config'
import { deploymentOrigin } from '../preview/origin'
import { isPublicDeployment } from '../share/store'
import {
  BROWSER_BUSY_HEADERS,
  CLOSE_DEADLINE_MS,
  FAILED_SHOT_HEADERS,
  FLAT_SHOT_RETRY_MS,
  isFlatShot,
  NO_STORE_HEADERS,
  OVER_BUDGET_HEADERS,
  pageShotBudgetKey,
  parseShotUrl,
  shotHeaders,
  shotLocation,
  SHOT_DEADLINE_MS,
  shotOptions,
  shotRequestAllowed,
  type ShotTarget,
} from './shot'

/** Rejects when the browser has not answered in time. */
export function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('shot timed out')), ms)
  })
  return Promise.race([work, expired]).finally(() => clearTimeout(timer))
}

export type Browser = Awaited<ReturnType<typeof puppeteer.launch>>

export async function launchBrowser(binding: Env['BROWSER']): Promise<Browser> {
  // The binding is what puppeteer drives; its type lacks `connect`, which
  // puppeteer's declaration asks for but never calls.
  return puppeteer.launch(
    binding as unknown as Parameters<typeof puppeteer.launch>[0],
  )
}

// In headless Chrome 152 the first Page.captureScreenshot can stall for
// about nine seconds on a new tab. The initial tab avoided the stall.
// Chrome 126 showed no stall. Production Browser Rendering is unverified.
export async function openShotPage(browser: Browser) {
  const [first] = await browser.pages().catch(() => [])
  return first ?? browser.newPage()
}

/**
 * Draws a page in an open browser and returns the JPEG. Dialogs the deck
 * opens are dismissed, so none waits for an answer no one gives.
 */
async function drawShot(
  browser: Browser,
  options: ReturnType<typeof shotOptions>,
): Promise<Uint8Array<ArrayBuffer>> {
  const page = await openShotPage(browser)
  page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {}))
  await page.setViewport(options.viewport)
  const deckOrigin = new URL(options.url).origin
  await page.setRequestInterception(true)
  page.on('request', (request) => {
    if (request.isInterceptResolutionHandled()) return
    const allowed = shotRequestAllowed(
      {
        url: request.url(),
        method: request.method(),
        preflightFor:
          request.headers()['access-control-request-method'] ?? null,
        navigation: request.isNavigationRequest(),
        mainFrame: request.frame() === page.mainFrame(),
      },
      deckOrigin,
    )
    return (allowed ? request.continue() : request.abort()).catch(() => {})
  })
  await page.goto(options.url, options.gotoOptions)
  const take = async () =>
    (await page.screenshot(
      options.screenshotOptions,
    )) as Uint8Array<ArrayBuffer>
  return retryFlatShot(take)
}

export async function retryFlatShot(
  take: () => Promise<Uint8Array<ArrayBuffer>>,
) {
  const first = await take()
  if (!isFlatShot(first.byteLength)) return first
  // The deck had not painted yet (an entrance animation, late fonts): give
  // it a moment and take it again, so a blank frame is not kept for good.
  await new Promise((resolve) => setTimeout(resolve, FLAT_SHOT_RETRY_MS))
  return take()
}

/**
 * Closes the browser, which ends its session and every page, popup and
 * download the deck opened. A close that fails or hangs is only recorded:
 * the picture already taken, or the failure already known, stands.
 */
export async function closeBrowser(browser: Browser) {
  try {
    await within(browser.close(), CLOSE_DEADLINE_MS)
  } catch (error) {
    console.warn('The browser did not close cleanly', error)
  }
}

/**
 * Opens a browser of the binding, takes the image, and always closes the
 * browser. `null` when the browser opened but took no image; rejects when
 * it could not be opened.
 */
async function takeWithBrowser(
  binding: Env['BROWSER'],
  options: ReturnType<typeof shotOptions>,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const browser = await launchBrowser(binding)
  try {
    return await within(drawShot(browser, options), SHOT_DEADLINE_MS)
  } catch {
    return null
  } finally {
    await closeBrowser(browser)
  }
}

const browserBusy = () =>
  new Response(null, { status: 503, headers: BROWSER_BUSY_HEADERS })
const failed = () =>
  new Response(null, { status: 503, headers: FAILED_SHOT_HEADERS })
const notFound = () =>
  new Response(null, { status: 404, headers: NO_STORE_HEADERS })

const overBudget = () =>
  new Response(null, { status: 503, headers: OVER_BUDGET_HEADERS })

/**
 * Whether the browser may be started for the target now. This runs only
 * when the internal cache has no answer, so images already taken, and
 * failures still remembered, do not count. The cover is not counted: a
 * deployment has one, and its failure is remembered for a minute.
 */
async function withinShotBudget(env: Env, target: ShotTarget) {
  if (target.kind === 'cover') return true
  const { success } = await env.PAGE_SHOT_RATE_LIMITER.limit({
    key: pageShotBudgetKey(target.deploymentId),
  })
  return success
}

/**
 * Takes one image for the internal cache: a deck's first slide or one of
 * its pages, as a browser draws it. Callers have already checked that
 * anyone may see the deployment, and for a page that its deck pages by
 * number.
 */
export async function takeCoverShot(
  env: Env,
  request: Request,
): Promise<Response> {
  const target = request.method === 'GET' ? parseShotUrl(request.url) : null
  const base = contentBaseOf(env)
  if (!target || !base || !env.BROWSER) return notFound()
  if (!(await withinShotBudget(env, target))) return overBudget()
  const { deploymentId } = target
  let shot: Uint8Array<ArrayBuffer> | null
  try {
    shot = await takeWithBrowser(
      env.BROWSER,
      shotOptions(
        `${deploymentOrigin(base, deploymentId)}${shotLocation(target)}`,
      ),
    )
  } catch {
    return browserBusy()
  }
  // A flat frame after the second try is not the slide; it is not kept, so
  // the cover shows the deck's name and is tried again in a minute.
  if (!shot || shot.byteLength === 0 || isFlatShot(shot.byteLength))
    return failed()
  // A deck stopped or replaced while the browser was open answered it with
  // an error page; that picture must not be kept as the deployment's image.
  if (!(await isPublicDeployment(env.DB, deploymentId))) {
    return notFound()
  }
  return new Response(shot, { headers: shotHeaders(deploymentId) })
}
