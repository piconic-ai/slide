import { openTestBrowser } from '../test-open-browser'
import { expect as expectLocator } from 'playwright/test'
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
  seedPublic,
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
let keysId: string
let hashId: string
let imagesId: string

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
  await signIn(env)
  keysId = await seedPublic(db, 'keys', 1, 'keys')
  hashId = await seedPublic(db, 'hash', 1, 'hash')
  imagesId = await seedPublic(db, 'images', 1, 'images')
  const images: Record<string, [string, string]> = {}
  for (const [index, color] of ['red', 'blue', 'green', 'orange'].entries()) {
    images[`${index + 1}.svg`] = [
      'image/svg+xml',
      `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`,
    ]
  }
  await putFiles(imagesId, {
    'index.html': [
      'text/html; charset=utf-8',
      `<!doctype html><body><img id="shot" src="/1.svg" width="64" height="64">
        <script>
          let n = 1
          document.addEventListener('keydown', event => {
            if (event.key === 'ArrowRight') n = Math.min(n + 1, 4)
            if (event.key === 'ArrowLeft') n = Math.max(n - 1, 1)
            document.querySelector('#shot').src = '/' + n + '.svg'
          })
        </script></body>`,
    ],
    ...images,
  })
  await putFiles(keysId, {
    'index.html': [
      'text/html; charset=utf-8',
      `<!doctype html><body>
        <div class="slide"></div><div class="slide"></div><div class="slide"></div>
        <div class="slide"></div><div class="slide"></div>
        <p id="page"></p>
        <script>
          const slides = document.querySelectorAll('.slide')
          let n = 1
          function render() {
            slides.forEach((slide, index) => { slide.hidden = index + 1 !== n })
            document.querySelector('#page').textContent = 'Keys ' + n
          }
          document.addEventListener('keydown', event => {
            if (event.key === 'ArrowRight') n = Math.min(n + 1, slides.length)
            if (event.key === 'ArrowLeft') n = Math.max(n - 1, 1)
            render()
          })
          render()
        </script></body>`,
    ],
  })
  await putFiles(hashId, {
    'index.html': [
      'text/html; charset=utf-8',
      `<!doctype html><body>
        <p id="page"></p>
        <script>
          function render() {
            const requested = Number(location.hash.slice(1))
            const n = Number.isInteger(requested) && requested >= 1 && requested <= 4 ? requested : 1
            document.querySelector('#page').textContent = 'Hash ' + n
          }
          document.addEventListener('keydown', event => {
            if (event.key === 'ArrowRight') location.hash = String((Number(location.hash.slice(1)) || 1) + 1)
          })
          window.addEventListener('hashchange', render)
          render()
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
  use: (context: BrowserContext) => Promise<void>,
) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (
        url.origin !== TEST_ORIGIN &&
        url.origin !== `https://d-${keysId}.content.example` &&
        url.origin !== `https://d-${hashId}.content.example` &&
        url.origin !== `https://d-${imagesId}.content.example`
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
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    await use(context)
  } finally {
    await context.close()
  }
}

test.each([
  { slug: 'keys', label: 'Keys', count: 5 },
  { slug: 'hash', label: 'Hash', count: 4 },
  { slug: 'images', count: 4 },
])(
  'F49-AC49: Given a public $slug deck without a total or end signal, When a phone reader opens vertical reading, Then all $count frames show their own page',
  async ({ slug, label, count }) => {
    await withPhoneContext(async (context) => {
      const page = await context.newPage()
      const violations: string[] = []
      page.on('console', (message) => {
        if (
          /Content Security Policy|violates the following/i.test(message.text())
        )
          violations.push(message.text())
      })
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}`)
      const trigger = page.locator('.viewer-vertical-trigger')
      await expect.poll(() => trigger.isVisible()).toBe(true)
      await trigger.click()
      const pages = page.locator('.reading-page')
      await expect.poll(() => pages.count(), { timeout: 30_000 }).toBe(count)
      for (let index = 0; index < count; index++) {
        const slot = pages.nth(index)
        await slot.scrollIntoViewIfNeeded()
        const handle = await slot
          .locator('iframe.reading-frame')
          .elementHandle()
        const frame = await handle.contentFrame()
        if (!frame) throw new Error(`Missing frame for page ${index + 1}`)
        if (slug === 'images') {
          await expectLocator(frame.locator('#shot')).toHaveAttribute(
            'src',
            new RegExp('/' + (index + 1) + '[.]svg$'),
            { timeout: 30_000 },
          )
          continue
        }
        await expectLocator(frame.locator('#page')).toHaveText(
          `${label} ${index + 1}`,
          { timeout: 30_000 },
        )
      }
      // A frame that was already loaded must not stay hidden until the 10 s wait for its first page message runs out.
      await expectLocator(page.locator('[data-verifying]')).toHaveCount(0, {
        timeout: 5_000,
      })
      expect(await pages.count()).toBe(count)
      expect(violations).toEqual([])
    })
  },
  90_000,
)
