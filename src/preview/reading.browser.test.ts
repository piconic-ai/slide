import { forwardedHeaders } from './test-frame-headers'
import { openTestBrowser } from '../test-open-browser'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import {
  chromium,
  type Browser,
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
