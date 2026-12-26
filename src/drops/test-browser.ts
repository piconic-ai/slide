import { routeOf } from '@/zero/shared'
import type { Browser, BrowserContext, Locator, Page, Route } from 'playwright'
import { expect } from 'vitest'
import server from '../app/routes'
import { landingOf } from '../auth/landing'
import { TEST_ORIGIN } from '../publication/test-support'

export type Exchange = Readonly<{
  method: string
  path: string
  status: number
}>

/** Whether a host is the origin the slides are served from, when one is set. */
const isUnder = (hostname: string, host: string | undefined): boolean =>
  host !== undefined && (hostname === host || hostname.endsWith(`.${host}`))

/** What a request to sign in asks for: where to land, and a kept file's token. */
const signInQuery = (url: URL): [string | undefined, string | undefined] => [
  url.searchParams.get('to') ?? undefined,
  url.searchParams.get('drop') ?? undefined,
]

// Playwright skips route interception after a fulfilled redirect. A refresh
// sends the browser back through the same local Worker for the next page.
async function fulfillWorkerResponse(
  route: Route,
  response: Response,
  followNavigation: boolean,
) {
  const location = response.headers.get('Location')
  if (
    followNavigation &&
    route.request().isNavigationRequest() &&
    response.status === 303 &&
    location
  )
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: { Refresh: '0; url=' + location },
      body: '',
    })
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  })
}

/** What the browser sends with a request, as the Worker is to read it. */
async function headersFor(request: ReturnType<Route['request']>) {
  const headers = await request.allHeaders()
  // Miniflare's asset proxy refuses an Origin outside its own hostnames,
  // which module scripts send; the service itself reads it on a POST.
  if (['GET', 'HEAD'].includes(request.method())) delete headers.origin
  else headers.origin = TEST_ORIGIN
  // Chromium adds where a page is asked for from, but tells no test.
  if (request.isNavigationRequest() && !request.frame().parentFrame()) {
    const ours = request.frame().url().startsWith(TEST_ORIGIN)
    headers['sec-fetch-site'] ??= ours ? 'same-origin' : 'none'
  }
  return headers
}

/**
 * A page of the service with its requests answered by the Worker, for tests
 * of the drop zone. The session cookie is HttpOnly and host-bound, so it is
 * added to each request instead of the browser's jar. Every exchange with
 * the service is noted. `hold` keeps a request waiting until the test lets
 * it go, to look at the page meanwhile.
 */
export async function openPage(
  browser: Browser,
  env: Env,
  path: string,
  options: Readonly<{
    cookie?: string
    lang?: string
    hold?: (method: string, path: string) => Promise<void> | void
    context?: BrowserContext
    followNavigation?: boolean
    controlTime?: boolean
    /**
     * Stands in for the login page: when the page goes to sign in, this gives the
     * session cookie the sign-in ends with, and the page lands where the
     * service would send it. From then on the cookie goes with each request.
     */
    signIn?: () => Promise<string>
    /** Answers with another environment from the moment it returns one. */
    envNow?: () => Env | undefined
    /** Answers 503 in place of the Worker while it returns true. */
    down?: (method: string, path: string) => boolean
    /** The host of the content origin, for a test that opens the slides. */
    contentHost?: string
    /** Gives the page as soon as it begins, for a test that holds what it loads. */
    waitUntil?: 'commit'
  }> = {},
): Promise<{ page: Page; exchanges: Exchange[]; errors: string[] }> {
  // A page opened in a context given here shares its storage with the
  // pages opened there before, as one browser profile does.
  const context =
    options.context ??
    (await browser.newContext({ locale: options.lang ?? 'ja-JP' }))
  const page = await context.newPage()
  if (options.controlTime) await page.clock.install()
  const exchanges: Exchange[] = []
  let signedInAs: string | undefined
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const content = isUnder(url.hostname, options.contentHost)
    if (url.origin !== TEST_ORIGIN && !content) return route.abort()
    const method = request.method()
    if (options.signIn && url.pathname === routeOf('GET /login')) {
      signedInAs = await options.signIn()
      exchanges.push({ method, path: url.pathname, status: 303 })
      // A redirect's next request would not come through this route.
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        headers: {
          Refresh: `0; url=${landingOf(...signInQuery(url))}`,
        },
        body: '',
      })
    }
    await options.hold?.(method, url.pathname)
    if (options.down?.(method, url.pathname)) {
      exchanges.push({ method, path: url.pathname, status: 503 })
      return route.fulfill({ status: 503, body: '' })
    }
    const headers = await headersFor(request)
    const cookie = signedInAs ?? options.cookie
    if (cookie && !content) headers.cookie = cookie
    const response = await server.fetch(
      new Request(url, {
        method,
        headers,
        body: (request.postDataBuffer() ?? undefined) as BodyInit | undefined,
        redirect: 'manual',
      }),
      options.envNow?.() ?? env,
    )
    if (url.pathname.startsWith('/api/') || response.status >= 400)
      exchanges.push({ method, path: url.pathname, status: response.status })
    await fulfillWorkerResponse(
      route,
      response,
      options.followNavigation === true,
    )
  })
  await page.goto(`${TEST_ORIGIN}${path}`, { waitUntil: options.waitUntil })
  return { page, exchanges, errors }
}

/** Every failed PUT is delivered before the user sees the retry prompt. */
export async function expectUploadFailure(
  page: Page,
  exchanges: readonly Exchange[],
) {
  const alert = page.locator('[data-drop-zone="new"] [role="alert"]')
  const failedPuts = () =>
    exchanges.filter(({ method, status }) => method === 'PUT' && status === 503)
  await expect
    .poll(() => failedPuts().length, { timeout: 60_000 })
    .toBeGreaterThan(0)
  await expect
    .poll(
      async () => {
        // The next backoff is scheduled only after fetch reads the previous 503.
        await page.clock.fastForward(4_000)
        return alert.allTextContents()
      },
      { timeout: 60_000 },
    )
    .toContain('受け取りを終えられませんでした。もう一度ドロップしてください。')
  expect(failedPuts()).toHaveLength(5)
}

export type DroppedFile = Readonly<{
  name: string
  type: string
  /** The file's content as text, or `bytes` for one that is not text. */
  text?: string
  bytes?: Uint8Array
}>

/** Drops files on an element, as dragging them from the desktop does. */
export async function dropFiles(
  page: Page,
  zone: string,
  files: readonly DroppedFile[],
) {
  const transfer = await page.evaluateHandle(
    (dropped) => {
      const data = new DataTransfer()
      for (const { name, type, base64 } of dropped) {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
        data.items.add(new File([bytes], name, { type }))
      }
      return data
    },
    files.map(({ name, type, text, bytes }) => ({
      name,
      type,
      base64: Buffer.from(bytes ?? text ?? '').toString('base64'),
    })),
  )
  // The frame takes the file. A document cached before it had one is all frame.
  const frame = page.locator(`${zone} .drop-frame`)
  const place = (await frame.count()) ? frame : page.locator(zone)
  for (const type of ['dragenter', 'dragover', 'drop'])
    await place.dispatchEvent(type, { dataTransfer: transfer })
}
