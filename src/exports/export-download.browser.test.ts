import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser } from 'playwright'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import app from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { openTestBrowser } from '../test-open-browser'
import { acquireZipLease } from './lease-store'
import { placeFiles, publish } from './test-upload'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
let browser: Browser, cookie: string, slug: string, origin: string

// Browser-managed downloads reach the Worker over an actual HTTP connection.
const http = createServer(async (request, reply) => {
  const headers = new Headers({ Cookie: cookie })
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === 'string' && name !== 'host' && name !== 'cookie')
      headers.set(name, value)
  }
  const response = await app.fetch(
    new Request(new URL(request.url ?? '/', TEST_ORIGIN), { headers }),
    env,
  )
  reply.writeHead(response.status, Object.fromEntries(response.headers))
  reply.end(Buffer.from(await response.arrayBuffer()))
})

beforeAll(async () => {
  await applyMigrations(env.DB)
  cookie = await signIn(env, 'alice')
  const placed = await placeFiles(env, cookie, {
    'index.html': '<title>Export this</title>',
  })
  await publish(env.DB, placed.slug, placed.deploymentId)
  slug = placed.slug
  browser = await openTestBrowser()
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(http.address() as AddressInfo).port}`
})
afterAll(async () => {
  await browser?.close()
  http.closeAllConnections()
  await new Promise<void>((resolve) => http.close(() => resolve()))
  await platform.dispose()
})

test.each([
  ['ja', false, '書き出しが終わるのを待っています', '戻る'],
  ['en', true, 'Waiting for another export to finish', 'Back'],
] as const)(
  'F35-AC3, F35-AC29: a reader using %s sees the busy page and can return and download the zip',
  async (locale, javaScriptEnabled, title, back) => {
    const context = await browser.newContext({
      locale,
      javaScriptEnabled,
      viewport: { width: 375, height: 700 },
    })
    const page = await context.newPage()
    const path = `/my/slides/${slug}/export/published.zip`
    try {
      await page.goto(`${origin}/settings/export?lang=${locale}`)
      const link = page.locator(`a[href="${path}"]`)
      const lease = await acquireZipLease(
        env.UPLOADS,
        OWNER_ID,
        Math.floor(Date.now() / 1000),
      )
      if (lease.kind !== 'acquired')
        throw new Error('could not hold the download')
      try {
        const incoming = page.waitForResponse(
          (response) =>
            response.url() === origin + path &&
            response.request().isNavigationRequest(),
        )
        await link.click()
        const response = await incoming
        expect(response.status()).toBe(429)
        expect(Number(response.headers()['retry-after'])).toBeGreaterThan(0)
        expect(response.headers()['cache-control']?.split(/,\s*/)).toEqual(
          expect.arrayContaining(['private', 'no-store']),
        )
        expect(response.headers()['x-service-stylesheet']).toMatch(/\.css$/)
        expect(
          await page.getByRole('heading', { name: title }).isVisible(),
        ).toBe(true)
        expect(
          await page.locator('html').evaluate((el) => el.scrollWidth),
        ).toBe(375)
        await page.getByRole('link', { name: back, exact: true }).click()
      } finally {
        await lease.release()
      }
      if (!(await link.isVisible()))
        await page.locator('#downloads > summary').click()
      const receiving = page.waitForEvent('download')
      await link.click()
      const download = await receiving
      expect(await download.failure()).toBeNull()
      expect(download.suggestedFilename()).toMatch(/\.zip$/)
      const stream = await download.createReadStream()
      const chunks = []
      for await (const chunk of stream!) chunks.push(chunk)
      expect(Buffer.concat(chunks).subarray(0, 4)).toEqual(
        Buffer.from([0x50, 0x4b, 3, 4]),
      )
    } finally {
      await context.close()
    }
  },
  30000,
)
