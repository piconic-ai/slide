import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  type Browser,
  type Frame,
  type BrowserContext,
  type Request as PlaywrightRequest,
} from 'playwright'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { uploadFiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  seedDeck,
  seedDeployment,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let browser: Browser
let deploymentId: string
let ownerLogin: string

async function putFiles(id: string, files: Record<string, [string, string]>) {
  for (const [index, [path, [type, body]]] of Object.entries(files).entries()) {
    const key = `${id}/${index}/lease`
    await platform.env.UPLOADS.put(key, body)
    await orm.insert(uploadFiles).values({
      deployment_id: id,
      id: String(index),
      path,
      size: body.length,
      sha256: 'f'.repeat(63) + index,
      media_type: type,
      object_key: key,
    })
  }
}

beforeAll(async () => {
  await applyMigrations(db)
  ownerLogin = await signIn(env)
  await seedDeck(db, 'private')
  deploymentId = await seedDeployment(db, 'private')
  await putFiles(deploymentId, {
    'index.html': [
      'text/html; charset=utf-8',
      `<!doctype html><body>
        <section>First</section><section>Second</section><section>Third</section>
        <p id="page"></p>
        <script>
          const page = Number(location.hash.slice(1)) || 1
          document.querySelectorAll('section').forEach((section, index) => {
            section.hidden = index + 1 !== page
          })
          document.querySelector('#page').textContent = 'Page ' + page
        </script></body>`,
    ],
  })
  browser = await openTestBrowser(chromium)
})

afterAll(async () => {
  await browser?.close()
  await platform.dispose()
})

const siteOf = (url: URL) => url.hostname.split('.').slice(-2).join('.')

/** Frames that have been answered a navigation. */
const moved = new WeakSet<Frame>()

/** The page whose request this is: who the Fetch Metadata speaks of. */
function initiatorOf(request: PlaywrightRequest, wasMoved: boolean) {
  const frame = request.frame()
  if (!request.isNavigationRequest()) return frame.url()
  // A navigation is made by the reader (a top frame), by a frame that
  // already holds a document of ours and moves itself (a page that refreshes
  // or redirects), or by the page around a frame not yet loaded.
  // A form the page posts is made by that page; an address is the reader's.
  if (!frame.parentFrame())
    return request.method() === 'POST' ? frame.url() : undefined
  return wasMoved ? frame.url() : frame.parentFrame()?.url()
}

const siteRelation = (from: URL | null, target: URL) => {
  if (!from) return 'none'
  if (from.origin === target.origin) return 'same-origin'
  return siteOf(from) === siteOf(target) ? 'same-site' : 'cross-site'
}

/**
 * The headers the Worker would receive. Firefox reports the Fetch Metadata
 * it sends. Chromium adds them after interception, so they are given the
 * values the network carries; the cookie is Chromium's own decision. The
 * values cover what these tests request (a page the reader opens, a frame,
 * a script), not every kind of request; Firefox is the engine that shows
 * what a browser really sends.
 */
async function forwardedHeaders(request: PlaywrightRequest) {
  const headers = await request.allHeaders()
  // The built component is same-origin in the browser; the local asset binding uses a different host.
  if (
    request.method() === 'GET' &&
    new URL(request.url()).pathname.startsWith('/components/')
  )
    delete headers.origin
  if ('sec-fetch-site' in headers) return headers
  const frame = request.frame()
  const navigation = request.isNavigationRequest()
  const initiator = initiatorOf(request, moved.has(frame))
  if (navigation) moved.add(frame)
  const from = initiator ? new URL(initiator) : null
  const dest = frame.parentFrame() ? 'iframe' : 'document'
  return {
    ...headers,
    'sec-fetch-site': siteRelation(from, new URL(request.url())),
    'sec-fetch-mode': navigation ? 'navigate' : 'no-cors',
    'sec-fetch-dest': navigation ? dest : request.resourceType(),
  }
}

const postBody = (request: PlaywrightRequest) => {
  const data = request.postDataBuffer()
  return data ? new Uint8Array(data) : null
}

async function withPhoneContext(
  use: (context: BrowserContext, launchStatuses: number[]) => Promise<void>,
) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    const launchStatuses: number[] = []
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (
        url.origin !== TEST_ORIGIN &&
        url.origin !== `https://d-${deploymentId}.content.example`
      )
        return route.abort()
      const response = await server.fetch(
        new Request(url, {
          method: request.method(),
          headers: await forwardedHeaders(request),
          body: postBody(request),
        }),
        env,
      )
      if (
        request.method() === 'POST' &&
        url.href === TEST_ORIGIN + '/api/slides/private/preview-launch'
      )
        launchStatuses.push(response.status)
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    await use(context, launchStatuses)
  } finally {
    await context.close()
  }
}

test('F49-AC41 F49-AC47: Given an author-only version of three pages on a phone, When the owner opens vertical reading, Then every frame shows its own page', async () => {
  const viewer = `${TEST_ORIGIN}/@owner/private?v=${deploymentId}`
  await withPhoneContext(async (context, launchStatuses) => {
    const [name, value] = ownerLogin.split('=')
    await context.addCookies([
      {
        name: name ?? '',
        value: value ?? '',
        url: TEST_ORIGIN,
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ])
    const page = await context.newPage()
    await page.goto(viewer)
    const trigger = page.locator('.viewer-vertical-trigger')
    await expect.poll(() => trigger.isVisible()).toBe(true)
    // The original frame has reported its total, so no probe is needed.
    await expect
      .poll(() => page.locator('.viewer[data-slide-total="3"]').isVisible())
      .toBe(true)
    await trigger.click()
    for (const selector of ['.reading-page', 'iframe.reading-frame']) {
      await expect
        .poll(() =>
          page.evaluate(
            (selector) => document.querySelectorAll(selector).length,
            selector,
          ),
        )
        .toBe(3)
    }
    for (const number of [1, 2, 3]) {
      const frame = page.frameLocator(
        `.reading-page:nth-child(${number}) iframe.reading-frame`,
      )
      await expect
        .poll(() => frame.locator('#page').textContent({ timeout: 1000 }))
        .toBe(`Page ${number}`)
    }
    expect(launchStatuses).toEqual([200, 200, 200])
  })
  await withPhoneContext(async (context) => {
    const page = await context.newPage()
    const response = await page.goto(viewer)
    expect(response?.status()).toBe(404)
  })
}, 30000)
